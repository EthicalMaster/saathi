import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BRAND } from '../shared/brand';
import { IPC_CHANNELS } from '../shared/ipc';
import { clampWidgetBounds, WIDGET_GEOMETRY } from '../shared/widgetGeometry';
import {
  AppConfigSchema,
  ChainEntrySchema,
  ChainKeySchema,
  ModelInfoSchema,
  ProviderIdSchema,
  type AppConfig,
} from '../shared/schemas';
import type {
  AgentStatusEvent,
  AudioSegmentDiagnostic,
  ProbeResult,
  ProviderId,
  ProviderRefreshProgressEvent,
  VoiceUsedInfo,
} from '../shared/types';
import { AgentSessionManager } from './agent/session';
import { ZypBrowserLayer } from './browser/playwrightLayer';
import { loadDotEnv } from './config/env';
import {
  createSafeStorageVerifier,
  migrateLegacyUserData,
  updateMigrationKeyCheck,
} from './config/migrateLegacy';
import { SecretStore } from './config/secrets';
import { ConfigStore } from './config/store';
import { buildRedactedDiagnostics } from './diagnostics';
import { MockDesktopDriver } from './desktop/mockDriver';
import { RealDesktopDriver, type ScreenCapturer } from './desktop/realDriver';
import { computeDownscaledSize } from './desktop/screenshot';
import { GeminiLiveSession } from './live/session';
import { LiveToolExecutor } from './live/tools';
import { GEMINI_LIVE_MODEL } from './live/systemPrompt';
import { createLogger } from './logging/logger';
import { AnthropicAdapter } from './providers/adapters/anthropic';
import { DeepSeekAdapter } from './providers/adapters/deepseek';
import { GeminiAdapter } from './providers/adapters/gemini';
import { GroqAdapter } from './providers/adapters/groq';
import { MockAdapter } from './providers/adapters/mock';
import { OllamaAdapter } from './providers/adapters/ollama';
import { OpenAICompatAdapter } from './providers/adapters/openaiCompat';
import { OpenRouterAdapter } from './providers/adapters/openrouter';
import { buildAutoChains, probeProviderCapabilities } from './providers/probe';
import { CostGuard } from './providers/costGuard';
import { ModelRegistry } from './providers/registry';
import { refreshProviderModels } from './providers/refresh';
import { ProviderRouter } from './providers/router';
import type { ProviderAdapter } from './providers/types';
import { buildContentSecurityPolicy } from './security/csp';
import { WorkspaceHub } from './services/workspaceHub';
import { DebugRigLog, isDebugRigEnabled } from './testing/debugRig';
import { isInternalCancel, presentFailure, presentUserMessage } from './services/presentation';
import { generateGroundedChatReply, ReplyHistory, type ConversationTurn } from './services/assistantReply';
import { FeedbackStore } from './learning/feedback';
import { HabitStore } from './learning/habitStore';
import { SiteCardStore } from './learning/siteCards';
import { filterWhisperHallucination, isVoiceStopPhrase } from './voice/autoVoice';
import {
  assessTranscriptConfidence,
  buildClarifyQuestion,
  buildSttVocabularyPrompt,
  isAffirmativeReply,
  isImpactfulActionText,
  isNegativeReply,
  repairTranscriptWithContext,
} from './voice/contextCorrect';
import { runDictation } from './voice/dictation';
import {
  AutoSleepController,
  DEFAULT_AUTO_SLEEP_SEC,
  isAddressedToAssistant,
  isSleepPhrase,
  shouldPauseForUserInput,
} from './voice/conversation';
import { SttService } from './voice/stt';
import { TtsService } from './voice/tts';
import { WakeEngineChain } from './voice/wake/chain';
import { PttWakeEngine } from './voice/wake/ptt';
import { TypedWakeEngine } from './voice/wake/typed';
import { VoskWakeEngine } from './voice/wake/vosk';
import { z } from 'zod';

const { logger } = createLogger();

// Configure brand userData path and migrate legacy profile BEFORE app.whenReady()
// so Chromium loads the migrated Local State (os_crypt key) for safeStorage decryption.
app.setName(BRAND.name);
const appDataRootDir = app.getPath('appData');
const resolvedUserDataDir = path.join(appDataRootDir, BRAND.slug);
app.setPath('userData', resolvedUserDataDir);
const preReadyMigration = migrateLegacyUserData({
  appDataDir: appDataRootDir,
  targetDir: resolvedUserDataDir,
});

let mainWindow: BrowserWindow | null = null;
let floatingWindow: BrowserWindow | null = null;
let audioHostWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let floatingMode: 'orb' | 'bar' | 'drawer' = 'orb';
let floatingPos = { x: 0, y: 0 };
const debugRig = new DebugRigLog();
const audioDiagnostics: AudioSegmentDiagnostic[] = [];
const pendingPlaybacks = new Map<string, (rms: number) => void>();
let activePartialAbort: AbortController | null = null;
let currentVoiceSessionId = 0;
let voiceCaptureActive = false;
let voiceCaptureSource: 'dashboard' | 'floating' | 'unknown' = 'unknown';
let currentAgentPhase: AgentStatusEvent['phase'] = 'idle';
let killSwitchHotkey = 'Escape';
let killSwitchRegistered = false;
let onKillSwitchPressed: (() => void) | null = null;
let pendingVoiceClarification: { suggested: string; expiresAt: number } | null = null;
let conversationActive = false;
let lastReplyFinishedAt = 0;
let lastDriverActionAt = 0;
let lastSelfUiInteractionAt = 0;
let lastCursorPos = { x: 0, y: 0 };

function markSelfUiInteraction(): void {
  lastSelfUiInteractionAt = Date.now();
}

function isPointInsideWindow(
  win: BrowserWindow | null,
  point: { x: number; y: number },
  pad = 48,
): boolean {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return false;
  const b = win.getBounds();
  return (
    point.x >= b.x - pad &&
    point.x <= b.x + b.width + pad &&
    point.y >= b.y - pad &&
    point.y <= b.y + b.height + pad
  );
}
let autoSleepController: AutoSleepController | null = null;

const ACTIVE_AGENT_PHASES = new Set<AgentStatusEvent['phase']>([
  'listening',
  'transcribing',
  'thinking',
  'observing',
  'acting',
  'verifying',
  'speaking',
  'awaiting_confirmation',
]);

function syncKillSwitchHotkey(): void {
  const shouldBeActive = voiceCaptureActive || ACTIVE_AGENT_PHASES.has(currentAgentPhase);
  if (shouldBeActive && !killSwitchRegistered && onKillSwitchPressed) {
    try {
      killSwitchRegistered = globalShortcut.register(killSwitchHotkey, onKillSwitchPressed);
    } catch {
      killSwitchRegistered = false;
    }
  } else if (!shouldBeActive && killSwitchRegistered) {
    try {
      globalShortcut.unregister(killSwitchHotkey);
    } catch {
      // Ignore unregister errors during shutdown
    }
    killSwitchRegistered = false;
  }
}

function cancelActiveVoiceCapture(reason?: string): void {
  conversationActive = false;
  autoSleepController?.stop();
  if (!voiceCaptureActive && !activePartialAbort) return;
  voiceCaptureActive = false;
  voiceCaptureSource = 'unknown';
  activePartialAbort?.abort();
  activePartialAbort = null;
  currentVoiceSessionId += 1;
  audioHostWindow?.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'cancel');
  broadcastPartialText({ text: '', isFinal: true });
  if (reason) {
    broadcastStatus({ phase: 'idle', message: reason });
  }
  syncKillSwitchHotkey();
}

function broadcastPartialText(payload: { text: string; isFinal: boolean; sessionId?: number }): void {
  mainWindow?.webContents.send(IPC_CHANNELS.VOICE_PARTIAL_TEXT, payload);
  floatingWindow?.webContents.send(IPC_CHANNELS.VOICE_PARTIAL_TEXT, payload);
}

async function ensureAudioHostReady(): Promise<BrowserWindow> {
  if (!audioHostWindow || audioHostWindow.isDestroyed()) {
    audioHostWindow = createAudioHostWindow();
  }
  const win = audioHostWindow;
  if (win.webContents.isLoading()) {
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      const timer = setTimeout(done, 4000);
      win.webContents.once('did-finish-load', () => {
        clearTimeout(timer);
        done();
      });
    });
  }
  return win;
}

function getModeSize(mode: 'orb' | 'bar' | 'drawer'): { width: number; height: number } {
  if (mode === 'orb') return { width: WIDGET_GEOMETRY.orb.width, height: WIDGET_GEOMETRY.orb.height };
  if (mode === 'bar') return { width: WIDGET_GEOMETRY.bar.width, height: WIDGET_GEOMETRY.bar.height };
  return { width: WIDGET_GEOMETRY.drawer.width, height: WIDGET_GEOMETRY.drawer.maxHeight };
}

function applyFloatingBounds(
  win: BrowserWindow,
  mode: 'orb' | 'bar' | 'drawer',
  desiredX: number,
  desiredY: number,
): { x: number; y: number; width: number; height: number } {
  const { width, height } = getModeSize(mode);
  const display = screen.getDisplayNearestPoint({ x: Math.round(desiredX), y: Math.round(desiredY) });
  const clamped = clampWidgetBounds(desiredX, desiredY, width, height, display.workArea, 0);
  win.setMinimumSize(width, height);
  win.setMaximumSize(width, height);
  win.setBounds(clamped, false);
  floatingMode = mode;
  floatingPos = { x: clamped.x, y: clamped.y };
  return clamped;
}

function createAudioHostWindow(): BrowserWindow {
  const preloadPath = resolvePreloadPath();
  const win = new BrowserWindow({
    width: 240,
    height: 120,
    show: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  attachDiagnostics(win, 'audio-host');
  const devUrl = process.env['VITE_DEV_SERVER_URL'];
  if (devUrl) {
    void win.loadURL(`${devUrl}#audio-host`);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'), { hash: 'audio-host' });
  }
  win.on('closed', () => {
    audioHostWindow = null;
  });
  return win;
}

function createElectronCapturer(): ScreenCapturer {
  return {
    getPrimaryDisplay: () => {
      const display = screen.getPrimaryDisplay();
      return {
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height,
        scaleFactor: display.scaleFactor,
      };
    },
    capturePngBase64: async (maxEdge: number) => {
      const primary = screen.getPrimaryDisplay();
      const target = computeDownscaledSize(
        primary.size.width * primary.scaleFactor,
        primary.size.height * primary.scaleFactor,
        maxEdge,
      );
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: target.width, height: target.height },
      });
      const first = sources[0];
      if (!first) return { base64: '', width: target.width, height: target.height };
      const buf = first.thumbnail.toPNG();
      const size = first.thumbnail.getSize();
      return {
        base64: buf.toString('base64'),
        width: size.width,
        height: size.height,
      };
    },
    readClipboard: () => clipboard.readText(),
    writeClipboard: (text) => clipboard.writeText(text),
    openExternalUrl: async (url) => {
      await shell.openExternal(url);
    },
  };
}

function broadcastStatus(event: AgentStatusEvent): void {
  currentAgentPhase = event.phase;
  syncKillSwitchHotkey();
  const safeEvent: AgentStatusEvent = {
    ...event,
    message: presentUserMessage(event.message, { phase: event.phase }),
  };
  mainWindow?.webContents.send(IPC_CHANNELS.AGENT_STATUS, safeEvent);
  floatingWindow?.webContents.send(IPC_CHANNELS.AGENT_STATUS, safeEvent);
}

function broadcastRefreshProgress(event: ProviderRefreshProgressEvent): void {
  mainWindow?.webContents.send(IPC_CHANNELS.PROVIDER_REFRESH_PROGRESS, event);
}

function broadcastConfigUpdated(cfg: AppConfig): void {
  mainWindow?.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, cfg);
  floatingWindow?.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, cfg);
}

function resolvePreloadPath(): string {
  const preloadPath = path.join(__dirname, '../preload/index.js');
  if (!fs.existsSync(preloadPath)) {
    const msg = `Preload script missing at ${preloadPath}. Run "npm run build" to bundle it.`;
    console.error(`[PRELOAD] ${msg}`);
    logger.error({ preloadPath }, msg);
  }
  return preloadPath;
}

function attachDiagnostics(win: BrowserWindow, label: string): void {
  win.webContents.on('preload-error', (_event, preloadPath, err) => {
    const detail = err instanceof Error ? err.message : String(err);
    console.error(`[PRELOAD-ERROR][${label}] ${preloadPath}: ${detail}`);
    logger.error({ label, preloadPath, err: detail }, 'Preload script failed to load');
  });

  win.webContents.on('console-message', (event) => {
    if (event.level === 'error' || event.level === 'warning') {
      console.log(`[RENDERER-${event.level.toUpperCase()}][${label}] ${event.message}`);
    }
  });
}

function runBridgeSelfTest(win: BrowserWindow, label: string): void {
  win.webContents.once('did-finish-load', () => {
    void (async () => {
      try {
        const result = (await win.webContents.executeJavaScript(
          `window.zyp && typeof window.zyp.ping === 'function' ? window.zyp.ping() : { ok: false, reason: 'window.zyp.ping is missing' }`,
        )) as { ok?: boolean; electronVersion?: string; reason?: string };

        if (result?.ok) {
          const msg = `[SELF-TEST][${label}] PASS — preload bridge active (Electron ${result.electronVersion ?? 'unknown'})`;
          console.log(msg);
          logger.info({ label, electronVersion: result.electronVersion }, 'Bridge self-test PASS');
        } else {
          const reason = result?.reason ?? 'unknown failure';
          const msg = `[SELF-TEST][${label}] FAIL — ${reason}`;
          console.error(msg);
          logger.error({ label, reason }, 'Bridge self-test FAIL');
        }
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        console.error(`[SELF-TEST][${label}] FAIL — ${detail}`);
        logger.error({ label, err: detail }, 'Bridge self-test FAIL');
      }
    })();
  });
}

function createDashboardWindow(): BrowserWindow {
  const preloadPath = resolvePreloadPath();
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 860,
    minHeight: 580,
    title: BRAND.name,
    backgroundColor: '#0f1115',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  attachDiagnostics(win, 'dashboard');
  runBridgeSelfTest(win, 'dashboard');

  const devUrl = process.env['VITE_DEV_SERVER_URL'];
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  win.on('minimize', () => {
    if (voiceCaptureActive && voiceCaptureSource === 'dashboard') {
      cancelActiveVoiceCapture('Mic stopped when window was minimized');
    }
  });

  win.on('closed', () => {
    if (voiceCaptureActive && voiceCaptureSource === 'dashboard') {
      cancelActiveVoiceCapture();
    }
    mainWindow = null;
  });
  return win;
}

function createFloatingWindow(configStore?: ConfigStore): BrowserWindow {
  const preloadPath = resolvePreloadPath();
  const primary = screen.getPrimaryDisplay();
  const width = WIDGET_GEOMETRY.orb.width;
  const height = WIDGET_GEOMETRY.orb.height;
  const saved = configStore?.get().widgetPosition[String(primary.id)];
  const defaultX = Math.round(primary.workArea.x + primary.workArea.width - width - 20);
  const defaultY = Math.round(primary.workArea.y + primary.workArea.height - height - 80);
  const clamped = clampWidgetBounds(
    saved?.x ?? defaultX,
    saved?.y ?? defaultY,
    width,
    height,
    primary.workArea,
    WIDGET_GEOMETRY.edgeMargin,
  );
  floatingMode = 'orb';
  floatingPos = { x: clamped.x, y: clamped.y };

  const win = new BrowserWindow({
    width,
    height,
    minWidth: width,
    minHeight: height,
    maxWidth: width,
    maxHeight: height,
    x: clamped.x,
    y: clamped.y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  attachDiagnostics(win, 'floating');

  const devUrl = process.env['VITE_DEV_SERVER_URL'];
  if (devUrl) {
    void win.loadURL(`${devUrl}#floating`);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'), { hash: 'floating' });
  }

  win.on('closed', () => {
    if (voiceCaptureActive && voiceCaptureSource === 'floating') {
      cancelActiveVoiceCapture();
    }
    floatingWindow = null;
  });
  return win;
}

async function bootstrap(): Promise<void> {
  const loadedEnvKeys = loadDotEnv();
  if (loadedEnvKeys.length > 0) {
    logger.info({ keys: loadedEnvKeys }, 'Loaded environment keys from .env');
  }

  // Enforce strict Content-Security-Policy headers (eliminates Electron insecure-CSP warning)
  const cspHeader = buildContentSecurityPolicy();
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [cspHeader],
      },
    });
  });

  // Grant microphone/media permissions cleanly to every Zyp window (Phase 5 Stage 2.1)
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media');
  });

  const userDataDir = resolvedUserDataDir;
  const keysDecryptOk = updateMigrationKeyCheck(userDataDir, createSafeStorageVerifier(safeStorage));
  if (preReadyMigration.migrated || preReadyMigration.copiedFiles.length > 0 || !keysDecryptOk || preReadyMigration.error) {
    logger.info(
      {
        migrated: preReadyMigration.migrated,
        copiedCount: preReadyMigration.copiedFiles.length,
        keysDecryptOk,
        configNormalized: preReadyMigration.configNormalized,
        backupKeptAt: preReadyMigration.backupKeptAt,
        error: preReadyMigration.error,
      },
      'Legacy profile migration result',
    );
  }
  const configStore = new ConfigStore(userDataDir);
  const loadResult = configStore.load();
  if (loadResult.recoveredFromCorruption) {
    logger.warn({ backupPath: loadResult.backupPath }, 'Recovered from corrupted config.json');
  }

  const secretStore = new SecretStore(userDataDir, safeStorage);
  const registry = new ModelRegistry({ cacheDir: userDataDir });
  registry.setUserModels(configStore.get().userModels);

  // Auto-enable any real provider that already has credentials configured (e.g. OpenRouter in .env)
  const keyProviders: ProviderId[] = [
    'groq',
    'gemini',
    'openrouter',
    'openai-compat',
    'anthropic',
    'deepseek',
  ];
  const providerPatch: Record<
    string,
    { enabled: boolean; timeoutMs: number; paid: boolean; headers: Record<string, string>; baseUrl?: string; defaultModel?: string }
  > = {};
  for (const pid of keyProviders) {
    const pCfg = configStore.get().providers[pid];
    if (pCfg && !pCfg.enabled && secretStore.get(pid)) {
      providerPatch[pid] = { ...pCfg, enabled: true };
    }
  }
  if (Object.keys(providerPatch).length > 0) {
    configStore.update({
      providers: { ...configStore.get().providers, ...providerPatch },
    });
  }

  const hasRealProviderKey = (): boolean =>
    keyProviders.some((pid) => Boolean(secretStore.get(pid)));

  let lastProbeResults: ProbeResult[] = [];

  const adapters = new Map<ProviderId, ProviderAdapter>();
  adapters.set('mock', new MockAdapter());
  adapters.set(
    'groq',
    new GroqAdapter({
      getApiKey: () => secretStore.get('groq'),
      baseUrl: configStore.get().providers.groq?.baseUrl,
      timeoutMs: configStore.get().providers.groq?.timeoutMs,
    }),
  );
  adapters.set(
    'gemini',
    new GeminiAdapter({
      getApiKey: () => secretStore.get('gemini'),
      baseUrl: configStore.get().providers.gemini?.baseUrl,
      timeoutMs: configStore.get().providers.gemini?.timeoutMs,
    }),
  );
  adapters.set(
    'openrouter',
    new OpenRouterAdapter({
      getApiKey: () => secretStore.get('openrouter'),
      baseUrl: configStore.get().providers.openrouter?.baseUrl,
      timeoutMs: configStore.get().providers.openrouter?.timeoutMs,
    }),
  );
  adapters.set(
    'openai-compat',
    new OpenAICompatAdapter({
      id: 'openai-compat',
      baseUrl: configStore.get().providers['openai-compat']?.baseUrl ?? 'https://api.openai.com/v1',
      getApiKey: () => secretStore.get('openai-compat'),
      timeoutMs: configStore.get().providers['openai-compat']?.timeoutMs,
    }),
  );
  adapters.set(
    'anthropic',
    new AnthropicAdapter({
      getApiKey: () => secretStore.get('anthropic'),
      baseUrl: configStore.get().providers.anthropic?.baseUrl,
      timeoutMs: configStore.get().providers.anthropic?.timeoutMs,
    }),
  );
  adapters.set(
    'deepseek',
    new DeepSeekAdapter({
      getApiKey: () => secretStore.get('deepseek'),
      baseUrl: configStore.get().providers.deepseek?.baseUrl,
      timeoutMs: configStore.get().providers.deepseek?.timeoutMs,
    }),
  );
  adapters.set(
    'ollama',
    new OllamaAdapter({
      baseUrl: configStore.get().providers.ollama?.baseUrl,
      timeoutMs: configStore.get().providers.ollama?.timeoutMs,
    }),
  );

  const costGuard = new CostGuard({ dataDir: userDataDir });

  const router = new ProviderRouter({
    adapters,
    registry,
    getConfig: () => configStore.get(),
    hasRealProviderKey,
    costGuard,
    onAuthFailure: (providerId, message) => {
      logger.warn({ providerId, message }, 'Provider disabled after auth failure');
      broadcastStatus({
        phase: 'error',
        message: presentFailure('auth_missing').message,
      });
    },
    onDeprecatedModel: (providerId, modelId) => {
      logger.warn({ providerId, modelId }, 'Model marked deprecated after 404');
    },
    onChainRepaired: (chainKey, entries) => {
      configStore.update({
        chains: { ...configStore.get().chains, [chainKey]: entries },
      });
      logger.info({ chainKey, count: entries.length }, 'Persisted repaired chain after 404');
    },
  });

  const mockDriver = new MockDesktopDriver();
  const realDriver = new RealDesktopDriver(createElectronCapturer());
  const getDriver = () => (configStore.get().useMockDesktop ? mockDriver : realDriver);

  const playWavViaAudioHost = (wav: Buffer, meta: VoiceUsedInfo): Promise<{ rms: number }> => {
    if (!audioHostWindow || audioHostWindow.isDestroyed()) {
      return Promise.resolve({ rms: 0 });
    }
    const requestId = `play_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    return new Promise<{ rms: number }>((resolve) => {
      const timer = setTimeout(() => {
        pendingPlaybacks.delete(requestId);
        resolve({ rms: 0 });
      }, 20000);
      pendingPlaybacks.set(requestId, (rms) => {
        clearTimeout(timer);
        resolve({ rms });
      });
      audioHostWindow?.webContents.send(IPC_CHANNELS.VOICE_PLAY_AUDIO, {
        requestId,
        wavBase64: wav.toString('base64'),
        meta,
      });
    });
  };

  const broadcastVoiceUsed = (info: VoiceUsedInfo): void => {
    if (isDebugRigEnabled()) debugRig.recordVoiceUsed(info);
    mainWindow?.webContents.send(IPC_CHANNELS.VOICE_USED_EVENT, info);
    floatingWindow?.webContents.send(IPC_CHANNELS.VOICE_USED_EVENT, info);
  };

  const tts = new TtsService(router, undefined, {
    cacheDir: userDataDir,
    saveAudioDir: () => process.env['ZYP_SAVE_AUDIO_DIR'],
    playWav: playWavViaAudioHost,
    onVoiceUsed: broadcastVoiceUsed,
    synthesizeGemini: async (prompt, opts) => {
      const gemini = adapters.get('gemini');
      if (!gemini?.speak) throw new Error('Gemini adapter missing speak()');
      const out = await gemini.speak(prompt, {
        voice: opts.voice,
        model: opts.model,
        signal: opts.signal,
      });
      return { data: Buffer.from(out.data), mimeType: out.mimeType, model: out.model };
    },
  });
  const stt = new SttService(router);

  autoSleepController = new AutoSleepController(
    (configStore.get().voice.autoSleepSec ?? DEFAULT_AUTO_SLEEP_SEC) * 1000,
    () => {
      cancelActiveVoiceCapture('Auto-paused listening after quiet idle time');
    },
  );

  const reopenMicAfterSpeech = async (): Promise<void> => {
    const vCfg = configStore.get().voice;
    if (!conversationActive || !vCfg.continuousConversation || vCfg.muted) return;
    // Wait a short echo tail after speaker playback ends so Zyp never hears itself
    await new Promise((r) => setTimeout(r, 260));
    if (!conversationActive || configStore.get().voice.muted) return;
    const win = await ensureAudioHostReady();
    if (!conversationActive) return;
    voiceCaptureActive = true;
    autoSleepController?.touch();
    syncKillSwitchHotkey();
    win.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'chime');
    win.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'start', 'continuous');
    broadcastStatus({ phase: 'listening', message: 'Listening…' });
  };

  const replyHistory = new ReplyHistory();
  const chatTurns: ConversationTurn[] = [];
  const pendingLiveConfirmations = new Map<string, (approved: boolean) => void>();

  const cancelPendingLiveConfirmations = () => {
    for (const resolve of pendingLiveConfirmations.values()) {
      resolve(false);
    }
    pendingLiveConfirmations.clear();
  };

  const broadcastLiveInterrupt = (reason: string) => {
    audioHostWindow?.webContents.send(IPC_CHANNELS.LIVE_INTERRUPT, reason);
    mainWindow?.webContents.send(IPC_CHANNELS.LIVE_INTERRUPT, reason);
    floatingWindow?.webContents.send(IPC_CHANNELS.LIVE_INTERRUPT, reason);
  };

  const broadcastLiveStatus = (state: string, detail?: string) => {
    const payload = { state, model: GEMINI_LIVE_MODEL, detail };
    mainWindow?.webContents.send(IPC_CHANNELS.LIVE_STATUS, payload);
    floatingWindow?.webContents.send(IPC_CHANNELS.LIVE_STATUS, payload);
  };

  const broadcastLiveTranscript = (role: 'user' | 'assistant', text: string, isFinal: boolean) => {
    const payload = { role, text, isFinal };
    mainWindow?.webContents.send(IPC_CHANNELS.LIVE_TRANSCRIPT, payload);
    floatingWindow?.webContents.send(IPC_CHANNELS.LIVE_TRANSCRIPT, payload);
  };

  const browserLayer = new ZypBrowserLayer(userDataDir);
  app.on('will-quit', () => {
    void browserLayer.close();
  });

  const liveToolExecutor = new LiveToolExecutor({
    getDriver,
    browser: browserLayer,
    requestConfirmation: (reason, actionClass) => {
      const confirmationId = `live_conf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (isDebugRigEnabled()) {
        debugRig.recordEvent('live:confirmationRequested', { confirmationId, actionClass, reason });
      }
      broadcastStatus({
        phase: 'awaiting_confirmation',
        message: `Confirm (${actionClass}): ${reason}`,
        confirmationId,
      });
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          pendingLiveConfirmations.delete(confirmationId);
          resolve(false);
        }, 60_000);
        pendingLiveConfirmations.set(confirmationId, (approved) => {
          clearTimeout(timer);
          resolve(approved);
        });
      });
    },
    onActionExecuted: (toolName, args, result) => {
      logger.info({ toolName, ok: result.ok, message: result.message }, 'Live tool executed');
      if (isDebugRigEnabled()) {
        debugRig.recordEvent('live:toolResult', {
          toolName,
          ok: result.ok,
          message: result.message,
          blocked: result.blocked,
          needsConfirmation: result.needsConfirmation,
          url: result.data?.['url'],
          title: result.data?.['title'],
          gate: result.data?.['gate'],
          changed: result.data?.['changed'],
          attempts: result.data?.['attempts'],
          filePath: result.data?.['filePath'],
          mode: result.data?.['mode'],
          argsPreview: Object.keys(args),
        });
      }
    },
  });

  let lastAssistantText = '';
  const liveSession = new GeminiLiveSession({
    getApiKey: () => secretStore.get('gemini'),
    toolExecutor: liveToolExecutor,
    model: GEMINI_LIVE_MODEL,
    voiceName: configStore.get().voice.ttsVoiceName || 'Puck',
    events: {
      onStateChange: (state, detail) => {
        broadcastLiveStatus(state, detail);
        if (isDebugRigEnabled()) debugRig.recordEvent('live:state', { state, detail });
      },
      onInputTranscript: (text, isFinal) => {
        if (isFinal) lastAssistantText = '';
        broadcastLiveTranscript('user', text, isFinal);
        broadcastPartialText({ text, isFinal });
        if (isDebugRigEnabled() && isFinal) debugRig.recordEvent('live:inputFinal', { text });
      },
      onOutputTranscript: (text, isFinal) => {
        lastAssistantText = text;
        broadcastLiveTranscript('assistant', text, isFinal);
        if (!isFinal) {
          broadcastStatus({ phase: 'speaking', message: text });
        } else if (isDebugRigEnabled()) {
          debugRig.recordEvent('live:outputFinal', { text });
        }
      },
      onAudioOut: (base64Pcm24k) => {
        audioHostWindow?.webContents.send(IPC_CHANNELS.LIVE_AUDIO_OUT, base64Pcm24k);
      },
      onInterrupted: (reason) => {
        lastAssistantText = '';
        cancelPendingLiveConfirmations();
        broadcastLiveInterrupt(reason);
        broadcastStatus({ phase: 'aborted', message: 'Stopped' });
        if (isDebugRigEnabled()) debugRig.recordEvent('live:interrupted', { reason });
      },
      onToolActivity: (phase, name, result) => {
        if (phase === 'start') {
          broadcastStatus({ phase: 'acting', message: `Running ${name}…` });
          if (isDebugRigEnabled()) debugRig.recordEvent('live:toolStart', { name });
        } else {
          broadcastStatus({
            phase: result?.ok ? 'speaking' : 'error',
            message: result?.message ?? `${name} finished`,
          });
        }
      },
      onTurnComplete: (metrics) => {
        logger.info({ ...metrics }, 'Gemini Live turn complete');
        if (isDebugRigEnabled()) {
          debugRig.recordEvent('live:turnComplete', { ...metrics });
        }
        broadcastStatus({ phase: 'done', message: lastAssistantText || 'Done' });
      },
      onFallbackNeeded: (reason) => {
        logger.warn({ reason }, 'Gemini Live unavailable — quiet fallback active');
      },
    },
  });

  app.on('will-quit', () => {
    cancelPendingLiveConfirmations();
    liveSession.close();
  });

  const sessions = new AgentSessionManager({
    router,
    getDriver,
    browser: browserLayer,
    getConfig: () => configStore.get(),
    generateChatReply: async (userText, language, signal) => {
      const reply = await generateGroundedChatReply({
        userText,
        language,
        router,
        history: replyHistory,
        recentTurns: chatTurns,
        signal,
      });
      chatTurns.push({ role: 'user', text: userText }, { role: 'assistant', text: reply });
      if (chatTurns.length > 24) chatTurns.splice(0, chatTurns.length - 24);
      return reply;
    },
    onTaskStart: () => {
      // Reset pause tracking for every new task so pre-action cursor movement never triggers pause
      lastDriverActionAt = 0;
      markSelfUiInteraction();
      try {
        lastCursorPos = screen.getCursorScreenPoint();
      } catch {
        // Ignore cursor check errors
      }
    },
    onDriverAction: () => {
      lastDriverActionAt = Date.now();
      try {
        lastCursorPos = screen.getCursorScreenPoint();
      } catch {
        // Ignore cursor check errors
      }
    },
    shouldPauseForUserInput: () => {
      if (configStore.get().useMockDesktop) return false;
      try {
        const cur = screen.getCursorScreenPoint();
        const overSelf =
          isPointInsideWindow(floatingWindow, cur) || isPointInsideWindow(mainWindow, cur);
        const dist = Math.hypot(cur.x - lastCursorPos.x, cur.y - lastCursorPos.y);
        const idleSec = powerMonitor.getSystemIdleTime();
        return shouldPauseForUserInput({
          lastDriverActionAt,
          cursorDistancePx: dist,
          systemIdleSec: idleSec,
          cursorOverSelfWindow: overSelf,
          lastSelfUiInteractionAt,
        });
      } catch {
        return false;
      }
    },
    onUiAction: (action) => {
      if (action === 'open_dashboard') {
        if (!mainWindow) mainWindow = createDashboardWindow();
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        return { ok: true, message: 'Opened Zyp Dashboard.' };
      }
      if (action === 'hide_bar') {
        floatingWindow?.hide();
        return { ok: true, message: 'Hidden floating bar.' };
      }
      if (!floatingWindow) floatingWindow = createFloatingWindow(configStore);
      floatingWindow.showInactive();
      return { ok: true, message: 'Showing floating bar.' };
    },
    onStatus: (evt) => {
      broadcastStatus(evt);
      const shouldSpeak =
        evt.phase === 'done' || evt.phase === 'error' || Boolean(evt.speakOnce);
      if (shouldSpeak && configStore.get().voice.ttsEnabled) {
        const vCfg = configStore.get().voice;
        const safeLine = presentUserMessage(evt.message, { phase: evt.phase });
        if (safeLine) {
          void tts
            .speak(safeLine, {
              voiceHint: vCfg.ttsVoiceName,
              perLanguageVoices: vCfg.perLanguageVoices,
              persona: vCfg.persona,
              ttsEngine: vCfg.ttsEngine,
              ttsModel: vCfg.ttsModel,
              language: vCfg.preferredLanguage === 'auto' ? undefined : vCfg.preferredLanguage,
            })
            .finally(() => {
              if (evt.phase === 'done' || evt.phase === 'error') {
                lastReplyFinishedAt = Date.now();
                void reopenMicAfterSpeech();
              }
            });
        }
      } else if ((evt.phase === 'done' || evt.phase === 'error') && conversationActive) {
        lastReplyFinishedAt = Date.now();
        void reopenMicAfterSpeech();
      }
    },
  });

  const hub = new WorkspaceHub({
    dataDir: userDataDir,
    getConfig: () => configStore.get(),
    updateConfig: (patch) => configStore.update(patch),
    router,
    runAgentCommand: async (cmd) => sessions.runCommand(cmd),
    onPauseForRedirect: (reason) => sessions.pauseForRedirect(reason),
    onResumeSuspended: async () => sessions.resumeSuspended(),
    executeTool: async (toolName, args) => {
      const drv = getDriver();
      if (toolName === 'open_app') return drv.openApp(String(args['name'] ?? ''));
      if (toolName === 'focus_window') return drv.focusWindow(String(args['title'] ?? ''));
      if (toolName === 'close_window') return drv.closeWindow(args['title'] ? String(args['title']) : undefined);
      if (toolName === 'type') return drv.type(String(args['text'] ?? ''));
      if (toolName === 'key') return drv.key(String(args['combo'] ?? ''));
      return { ok: true, message: `Executed ${toolName}` };
    },
  });
  await hub.memory.load();

  const voskDir = path.join(userDataDir, 'models', 'vosk');
  const pttEngine = new PttWakeEngine(true);
  const wakeChain = new WakeEngineChain(
    [new VoskWakeEngine(voskDir), pttEngine, new TypedWakeEngine()],
    os.platform() === 'win32' || os.platform() === 'darwin',
  );
  await wakeChain.start((phrase) => {
    logger.info({ phrase }, 'Wake triggered');
    if (!floatingWindow) floatingWindow = createFloatingWindow(configStore);
    floatingWindow.showInactive();
    broadcastStatus({ phase: 'listening', message: 'Listening... speak or type your command.' });
  });

  const toggleFloating = () => {
    if (!floatingWindow) floatingWindow = createFloatingWindow(configStore);
    if (floatingWindow.isVisible()) {
      if (voiceCaptureActive && voiceCaptureSource === 'floating') {
        cancelActiveVoiceCapture('Mic stopped when bar was hidden');
      }
      floatingWindow.hide();
    } else {
      floatingWindow.showInactive();
    }
  };

  // Register IPC handlers with strict zod validation
  ipcMain.handle(IPC_CHANNELS.APP_PING, () => ({
    ok: true,
    electronVersion: process.versions.electron,
    preloadLoaded: true,
    timestamp: new Date().toISOString(),
  }));
  ipcMain.handle(IPC_CHANNELS.APP_SELF_CHECK, async () => {
    const activeDriver = getDriver();
    const driverMode: 'Real' | 'Mock' = activeDriver.name === 'mock' ? 'Mock' : 'Real';
    const steps: Array<{ name: string; ok: boolean; detail: string }> = [];
    const openRes = await activeDriver.openApp('notepad');
    steps.push({ name: 'Notepad open', ok: openRes.ok, detail: openRes.message });
    await activeDriver.wait(driverMode === 'Real' ? 1000 : 10);
    if (driverMode === 'Real') {
      await activeDriver.focusWindow('Notepad');
      await activeDriver.wait(250);
    }
    const text = 'zyp self-check ok';
    const typeRes = await activeDriver.type(text);
    steps.push({ name: 'Notepad type', ok: typeRes.ok, detail: typeRes.message });
    const closeRes = await activeDriver.closeApp('notepad');
    steps.push({
      name: 'Notepad close',
      ok: closeRes.ok || Boolean(closeRes.needsUserConfirmation),
      detail: closeRes.message,
    });
    const firstChain = configStore.get().chains['vision+tools']?.[0];
    return {
      ok: steps.every((s) => s.ok),
      driverMode,
      providerId: firstChain?.providerId,
      modelId: firstChain?.modelId,
      steps,
    };
  });

  ipcMain.handle(IPC_CHANNELS.CONFIG_GET, () => configStore.get());
  ipcMain.handle(IPC_CHANNELS.CONFIG_UPDATE, (_e, patch: unknown) => {
    const partial = AppConfigSchema.partial().parse(patch);
    const updated = configStore.update(partial as Partial<AppConfig>);
    autoSleepController?.setTimeoutMs((updated.voice.autoSleepSec ?? DEFAULT_AUTO_SLEEP_SEC) * 1000);
    if (updated.voice.muted || !updated.voice.continuousConversation) {
      conversationActive = false;
      autoSleepController?.stop();
    }
    broadcastConfigUpdated(updated);
    return updated;
  });
  ipcMain.handle(IPC_CHANNELS.CONFIG_EXPORT, () => configStore.exportSanitized());
  ipcMain.handle(IPC_CHANNELS.CONFIG_IMPORT, (_e, jsonText: unknown) => {
    const text = z.string().parse(jsonText);
    return configStore.importSanitized(text);
  });

  ipcMain.handle(IPC_CHANNELS.SECRET_SET, (_e, providerId: unknown, key: unknown) => {
    const pid = ProviderIdSchema.parse(providerId);
    const val = z.string().parse(key);
    secretStore.set(pid, val);
    router.reEnableProvider(pid);
    const pCfg = configStore.get().providers[pid];
    if (pCfg && !pCfg.enabled && val.trim().length > 0) {
      configStore.update({
        providers: { ...configStore.get().providers, [pid]: { ...pCfg, enabled: true } },
      });
    }
    return secretStore.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.SECRET_STATUS, () => secretStore.getStatus());
  ipcMain.handle(IPC_CHANNELS.SECRET_CLEAR, (_e, providerId: unknown) => {
    const pid = ProviderIdSchema.parse(providerId);
    secretStore.clear(pid);
    return secretStore.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_HEALTH, async (_e, providerId: unknown) => {
    const pid = ProviderIdSchema.parse(providerId);
    const adapter = adapters.get(pid);
    if (!adapter) {
      return {
        ok: false,
        providerId: pid,
        message: 'Adapter not registered',
        checkedAt: new Date().toISOString(),
      };
    }
    return adapter.health();
  });
  ipcMain.handle(IPC_CHANNELS.PROVIDER_REFRESH_MODELS, async (_e, providerId: unknown) => {
    const targets: ProviderAdapter[] = [];
    if (providerId) {
      const pid = ProviderIdSchema.parse(providerId);
      const adapter = adapters.get(pid);
      if (adapter) targets.push(adapter);
    } else {
      targets.push(...adapters.values());
    }
    return refreshProviderModels({
      adapters: targets,
      registry,
      router,
      onProgress: (evt) => broadcastRefreshProgress(evt),
      onError: (pid, errorMessage) =>
        logger.warn({ providerId: pid, errorMessage }, 'listModels failed'),
    });
  });
  ipcMain.handle(IPC_CHANNELS.PROVIDER_LIST_MODELS, () => registry.listAll());
  ipcMain.handle(IPC_CHANNELS.PROVIDER_ADD_CUSTOM_MODEL, (_e, rawModel: unknown) => {
    const model = ModelInfoSchema.parse(rawModel);
    const all = registry.addUserModel(model);
    configStore.update({
      userModels: [
        ...configStore
          .get()
          .userModels.filter((m) => !(m.providerId === model.providerId && m.id === model.id)),
        { ...model, source: 'user' },
      ],
    });
    return all;
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_PROBE, async () => {
    const probeRes = await probeProviderCapabilities({
      adapters,
      registry,
      router,
      hasKey: (pid) => Boolean(secretStore.get(pid)),
    });
    lastProbeResults = probeRes.results;
    return probeRes;
  });

  ipcMain.handle(IPC_CHANNELS.CHAIN_AUTO_CONFIGURE, () => {
    const updatedChains = buildAutoChains(lastProbeResults, configStore.get().chains);
    return configStore.update({ chains: updatedChains });
  });

  ipcMain.handle(IPC_CHANNELS.DIAGNOSTICS_COPY, () => {
    const displays = screen.getAllDisplays().map((d) => ({
      width: d.bounds.width,
      height: d.bounds.height,
      scaleFactor: d.scaleFactor,
      x: d.bounds.x,
      y: d.bounds.y,
    }));
    const text = buildRedactedDiagnostics({
      appVersion: app.getVersion(),
      driverMode: configStore.get().useMockDesktop ? 'Mock' : 'Real',
      safetyMode: configStore.get().safety.mode,
      allowMockProvider: configStore.get().allowMockProvider,
      displays,
      attempts: router.attemptLog.list(),
      lastSteps: sessions.getLastSteps(),
    });
    clipboard.writeText(text);
    return text;
  });

  ipcMain.handle(IPC_CHANNELS.CHAIN_UPDATE, (_e, rawKey: unknown, rawEntries: unknown) => {
    const key = ChainKeySchema.parse(rawKey);
    const entries = z.array(ChainEntrySchema).parse(rawEntries);
    const current = configStore.get().chains;
    return configStore.update({ chains: { ...current, [key]: entries } });
  });

  ipcMain.handle(IPC_CHANNELS.AGENT_RUN, async (_e, rawCommand: unknown) => {
    const command = z.string().min(1).max(2000).parse(rawCommand);
    return hub.orchestrateCommand(command);
  });
  ipcMain.handle(IPC_CHANNELS.AGENT_STOP, () => {
    tts.stop();
    sessions.stop();
  });
  ipcMain.handle(IPC_CHANNELS.AGENT_CONFIRM, (_e, rawId: unknown, rawApproved: unknown) => {
    const id = z.string().parse(rawId);
    const approved = z.boolean().parse(rawApproved);
    const livePending = pendingLiveConfirmations.get(id);
    if (livePending) {
      pendingLiveConfirmations.delete(id);
      livePending(approved);
      return;
    }
    sessions.respondConfirmation(id, approved);
  });

  ipcMain.handle(IPC_CHANNELS.AGENTS_LIST, () => hub.listAgents());
  ipcMain.handle(IPC_CHANNELS.CAPABILITIES_LIST, () => hub.listCapabilities());
  ipcMain.handle(IPC_CHANNELS.CAPABILITIES_TOGGLE, (_e, rawName: unknown, rawEnabled: unknown) =>
    hub.toggleCapability(z.string().parse(rawName), z.boolean().parse(rawEnabled)),
  );
  ipcMain.handle(IPC_CHANNELS.QUOTA_GET, () => hub.quota.getSnapshot());
  ipcMain.handle(IPC_CHANNELS.SPEND_GET, () => costGuard.getSnapshot());
  ipcMain.handle(IPC_CHANNELS.LATENCY_STATS_GET, () => hub.latency.getAllStats());
  ipcMain.handle(IPC_CHANNELS.MEMORY_TIERS_GET, () => hub.getMemoryTiersSnapshot());
  ipcMain.handle(IPC_CHANNELS.MEMORY_TIERS_ADD_FACT, (_e, rawKey: unknown, rawVal: unknown) => {
    const res = hub.memoryTiers.addSemanticFact(z.string().min(1).parse(rawKey), z.string().min(1).parse(rawVal), 'stated');
    return { stored: res.stored, snapshot: hub.getMemoryTiersSnapshot() };
  });
  ipcMain.handle(IPC_CHANNELS.MEMORY_TIERS_FORGET_FACT, (_e, rawNeedle: unknown) => {
    hub.memoryTiers.forgetMatching(z.string().min(1).parse(rawNeedle));
    return hub.getMemoryTiersSnapshot();
  });
  ipcMain.handle(IPC_CHANNELS.MEMORY_TIERS_FORGET_ALL, () => {
    hub.memoryTiers.forgetEverything();
    return hub.getMemoryTiersSnapshot();
  });
  ipcMain.handle(IPC_CHANNELS.MEMORY_TIERS_EXPORT, () =>
    JSON.stringify(hub.memoryTiers.exportAll(), null, 2),
  );
  ipcMain.handle(IPC_CHANNELS.OFFICE_CREATE_TABLE, (_e, rawReq: unknown) => {
    const parsed = z
      .object({
        fileName: z.string().min(1),
        sheetName: z.string().optional(),
        headers: z.array(z.string()).min(1),
        rows: z.array(
          z.array(
            z.union([
              z.string(),
              z.number(),
              z.object({ value: z.union([z.string(), z.number()]), formula: z.string().optional() }),
            ]),
          ),
        ),
      })
      .parse(rawReq);
    return hub.createOfficeTable(parsed);
  });
  ipcMain.handle(IPC_CHANNELS.WRITER_DRAFT, (_e, rawReq: unknown) => {
    const parsed = z
      .object({
        purpose: z.string().min(1),
        recipient: z.string().optional(),
        language: z.enum(['en', 'hi', 'hinglish']).default('hinglish'),
        tone: z.enum(['polite', 'formal', 'casual']).optional(),
      })
      .parse(rawReq);
    return hub.createWriterDraft(parsed);
  });
  ipcMain.handle(IPC_CHANNELS.ROUTINES_LIST, () => hub.listRoutines());
  ipcMain.handle(
    IPC_CHANNELS.ROUTINES_SAVE,
    (_e, name: unknown, trigger: unknown, goal: unknown, commands: unknown) =>
      hub.saveRoutine(
        z.string().min(1).parse(name),
        z.string().min(1).parse(trigger),
        z.string().min(1).parse(goal),
        z.array(z.string()).parse(commands),
      ),
  );
  ipcMain.handle(IPC_CHANNELS.ROUTINES_DELETE, (_e, id: unknown) =>
    hub.deleteRoutine(z.string().parse(id)),
  );
  ipcMain.handle(IPC_CHANNELS.ROUTINES_RUN, (_e, id: unknown) =>
    hub.runRoutine(z.string().parse(id)),
  );
  ipcMain.handle(IPC_CHANNELS.WORKSPACES_GET, () => hub.getApprovedFolders());
  ipcMain.handle(IPC_CHANNELS.WORKSPACES_SET, (_e, folders: unknown) =>
    hub.setApprovedFolders(z.array(z.string()).parse(folders)),
  );
  ipcMain.handle(IPC_CHANNELS.MEMORY_STATE, () => hub.getMemoryState());
  ipcMain.handle(IPC_CHANNELS.MEMORY_SET_ENABLED, (_e, enabled: unknown) =>
    hub.setMemoryEnabled(z.boolean().parse(enabled)),
  );
  ipcMain.handle(IPC_CHANNELS.MEMORY_SEARCH, (_e, query: unknown) =>
    hub.searchMemory(z.string().parse(query)),
  );
  ipcMain.handle(IPC_CHANNELS.MEMORY_DELETE_ALL, () => hub.deleteAllMemory());
  ipcMain.handle(IPC_CHANNELS.TASKS_JOURNALS_GET, () => hub.listJournals());
  ipcMain.handle(IPC_CHANNELS.TASKS_RESUME, (_e, id: unknown) =>
    hub.resumeJournal(z.string().parse(id)),
  );
  ipcMain.handle(IPC_CHANNELS.SIKHAO_STATUS, () => hub.getSikhaoStatus());
  ipcMain.handle(IPC_CHANNELS.SIKHAO_START, () => hub.startSikhao());
  ipcMain.handle(IPC_CHANNELS.SIKHAO_STOP, (_e, goal: unknown, trigger: unknown) =>
    hub.stopSikhao(
      typeof goal === 'string' ? goal : undefined,
      typeof trigger === 'string' ? trigger : undefined,
    ),
  );
  ipcMain.handle(IPC_CHANNELS.RESEARCH_RUN, (_e, req: unknown) => {
    const parsed = z
      .object({
        topic: z.string().min(1),
        audience: z.string().optional(),
        language: z.string().optional(),
        slideCount: z.number().int().min(3).max(15).optional(),
        outputDir: z.string().optional(),
      })
      .parse(req);
    return hub.runResearch(parsed);
  });
  ipcMain.handle(IPC_CHANNELS.NAVIGATOR_ANALYZE, (_e, url: unknown, html: unknown) =>
    hub.analyzeGovPage(z.string().min(1).parse(url), typeof html === 'string' ? html : undefined),
  );
  ipcMain.handle(IPC_CHANNELS.CODER_RUN, (_e, req: unknown) => {
    const parsed = z
      .object({
        workspaceDir: z.string().min(1),
        bugDescription: z.string().min(1),
        testCommand: z.string().optional(),
      })
      .parse(req);
    return hub.runCoderTask(parsed);
  });
  ipcMain.handle(IPC_CHANNELS.CODER_REVERT, (_e, ws: unknown, ref: unknown) =>
    hub.revertCoderCheckpoint(z.string().min(1).parse(ws), z.string().min(1).parse(ref)),
  );
  ipcMain.handle(IPC_CHANNELS.BROWSER_STATUS, () => hub.getBrowserStatus());

  ipcMain.handle(IPC_CHANNELS.LOGS_GET, () => router.attemptLog.list());
  ipcMain.handle(IPC_CHANNELS.AUDIT_GET, () => sessions.getAuditLogs());
  ipcMain.handle(IPC_CHANNELS.TASKS_GET, () => sessions.getRecentTasks());
  ipcMain.handle(IPC_CHANNELS.VOICE_STATUS, () => wakeChain.getStatus());
  ipcMain.handle(IPC_CHANNELS.VOICE_TRANSCRIBE, async (_e, audioBase64: unknown, mimeType: unknown) => {
    const started = Date.now();
    const b64 = z.string().parse(audioBase64);
    const mime = z.string().default('audio/wav').parse(mimeType);
    const res = await stt.transcribe(
      { data: Buffer.from(b64, 'base64'), mimeType: mime, filename: 'input.wav' },
      { language: configStore.get().language },
    );
    return {
      text: res.transcript?.text ?? '',
      providerId: res.transcript?.providerId ?? 'typed-fallback',
      language: res.transcript?.language,
      latencyMs: Date.now() - started,
    };
  });
  ipcMain.handle(
    IPC_CHANNELS.VOICE_DICTATE,
    async (_e, audioBase64: unknown, mimeType: unknown, style: unknown) => {
      const b64 = z.string().parse(audioBase64);
      const mime = z.string().default('audio/wav').parse(mimeType);
      const st = z
        .enum(['raw', 'professional_english', 'hindi', 'short'])
        .default('raw')
        .parse(style);
      const res = await runDictation({
        audio: { data: Buffer.from(b64, 'base64'), mimeType: mime, filename: 'dictation.wav' },
        router,
        style: st,
        pasteFn: async (text) => {
          clipboard.writeText(text);
          if (!configStore.get().useMockDesktop) {
            await getDriver().key('Ctrl+v');
          }
        },
      });
      return {
        rawTranscript: res.rawTranscript,
        finalText: res.finalText,
        providerId: res.providerId ?? 'none',
      };
    },
  );
  ipcMain.handle(IPC_CHANNELS.VOICE_STOP, () => {
    conversationActive = false;
    autoSleepController?.stop();
    voiceCaptureActive = false;
    voiceCaptureSource = 'unknown';
    activePartialAbort?.abort();
    activePartialAbort = null;
    currentVoiceSessionId += 1;
    cancelPendingLiveConfirmations();
    liveSession.interrupt('user-stop');
    tts.stop();
    sessions.stop();
    audioHostWindow?.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'cancel');
    syncKillSwitchHotkey();
  });
  ipcMain.handle(IPC_CHANNELS.LIVE_START, async () => {
    if (!liveSession.hasApiKey()) {
      return { ok: false, mode: 'fallback' as const, model: GEMINI_LIVE_MODEL, reason: 'No Gemini key' };
    }
    const ok = await liveSession.connect();
    return {
      ok,
      mode: ok ? ('live' as const) : ('fallback' as const),
      model: GEMINI_LIVE_MODEL,
      ...(ok ? {} : { reason: 'Live session could not connect' }),
    };
  });
  ipcMain.handle(IPC_CHANNELS.LIVE_STOP, () => {
    cancelPendingLiveConfirmations();
    liveSession.interrupt('user-stop');
    voiceCaptureActive = false;
    audioHostWindow?.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'cancel');
    syncKillSwitchHotkey();
  });
  ipcMain.on(IPC_CHANNELS.LIVE_AUDIO_IN, (_e, base64Pcm16k: unknown) => {
    if (typeof base64Pcm16k === 'string' && base64Pcm16k.length > 0) {
      liveSession.sendAudioChunk(base64Pcm16k);
    }
  });
  ipcMain.on(IPC_CHANNELS.LIVE_SPEECH_END, () => {
    liveSession.sendAudioStreamEnd();
  });
  ipcMain.handle(IPC_CHANNELS.LIVE_TEXT_SEND, async (_e, rawText: unknown) => {
    const text = z.string().min(1).max(2000).parse(rawText);
    if (!liveSession.hasApiKey()) {
      return { ok: false, mode: 'fallback' as const, message: 'No Gemini key' };
    }
    const connected = await liveSession.connect();
    if (!connected) {
      return { ok: false, mode: 'fallback' as const, message: 'Gemini Live unreachable' };
    }
    liveSession.sendText(text);
    return { ok: true, mode: 'live' as const };
  });
  ipcMain.handle(IPC_CHANNELS.VOICE_START_CAPTURE, async (e, mode: unknown) => {
    markSelfUiInteraction();
    voiceCaptureActive = true;
    if (configStore.get().voice.continuousConversation) {
      conversationActive = true;
      autoSleepController?.start();
    }
    voiceCaptureSource =
      mainWindow && e.sender === mainWindow.webContents
        ? 'dashboard'
        : floatingWindow && e.sender === floatingWindow.webContents
          ? 'floating'
          : 'unknown';
    syncKillSwitchHotkey();
    const win = await ensureAudioHostReady();
    if (!voiceCaptureActive) return; // Cancelled while audioHost was loading
    win.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'start', typeof mode === 'string' ? mode : 'tap');
  });
  ipcMain.handle(IPC_CHANNELS.VOICE_STOP_CAPTURE, () => {
    markSelfUiInteraction();
    activePartialAbort?.abort();
    activePartialAbort = null;
    if (voiceCaptureActive && liveSession.getState() !== 'ready') {
      broadcastStatus({ phase: 'transcribing', message: 'Processing speech…' });
    }
    audioHostWindow?.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'stop');
  });
  ipcMain.on(IPC_CHANNELS.VOICE_CAPTURE_PROCESSING, () => {
    if (voiceCaptureActive) {
      broadcastStatus({ phase: 'transcribing', message: 'Processing speech…' });
    }
  });
  ipcMain.on(IPC_CHANNELS.VOICE_AUDIO_LEVEL, (_e, level: unknown, source: unknown) => {
    const lvl = typeof level === 'number' ? Math.max(0, Math.min(1, level)) : 0;
    const src = source === 'tts' ? 'tts' : 'mic';
    floatingWindow?.webContents.send(IPC_CHANNELS.VOICE_AUDIO_LEVEL, lvl, src);
    mainWindow?.webContents.send(IPC_CHANNELS.VOICE_AUDIO_LEVEL, lvl, src);
  });
  ipcMain.on(IPC_CHANNELS.VOICE_AUDIO_PLAYBACK_DONE, (_e, requestId: unknown, rms: unknown) => {
    if (typeof requestId === 'string') {
      const done = pendingPlaybacks.get(requestId);
      if (done) {
        pendingPlaybacks.delete(requestId);
        done(typeof rms === 'number' ? rms : 0);
      }
    }
  });
  ipcMain.on(IPC_CHANNELS.VOICE_SEGMENT_RECORD, (_e, seg: unknown) => {
    if (!seg || typeof seg !== 'object') return;
    const rec = seg as Omit<AudioSegmentDiagnostic, 'id' | 'timestamp'>;
    audioDiagnostics.unshift({
      ...rec,
      id: `seg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timestamp: new Date().toISOString(),
    });
    if (audioDiagnostics.length > 10) audioDiagnostics.length = 10;
    if (rec.filteredReason) {
      voiceCaptureActive = false;
      voiceCaptureSource = 'unknown';
      broadcastStatus({ phase: 'error', message: rec.filteredReason });
    }
  });
  ipcMain.handle(IPC_CHANNELS.VOICE_DIAGNOSTICS_GET, () => [...audioDiagnostics]);
  const testSetDir = path.join(userDataDir, 'voice-testset');
  const siteCards = new SiteCardStore({ dataDir: userDataDir });
  siteCards.load();
  const feedbackStore = new FeedbackStore(userDataDir);
  const habitStore = new HabitStore(userDataDir);
  habitStore.decayUnused();

  ipcMain.handle(IPC_CHANNELS.FEEDBACK_RECORD, (_e, rawReq: unknown) => {
    const req = z
      .object({
        taskId: z.string().min(1),
        command: z.string().min(1),
        rating: z.enum(['up', 'down']),
        correction: z.string().optional(),
      })
      .parse(rawReq);
    feedbackStore.record({ ...req, source: 'ui' });
    if (req.rating === 'down' && req.correction?.trim()) {
      habitStore.observe(req.command, req.correction.trim());
    }
    return { ok: true };
  });
  ipcMain.handle(IPC_CHANNELS.FEEDBACK_LIST, () => feedbackStore.list());
  ipcMain.handle(IPC_CHANNELS.LEARNING_GET, () => ({
    sites: siteCards.list().map((c) => ({
      id: c.id,
      name: c.name,
      trust: c.trust,
      requiresLogin: c.requiresLogin,
      verifiedPublic: c.verifiedPublic,
    })),
    habits: habitStore.list().map((h) => ({
      id: h.id,
      triggerPhrase: h.triggerPhrase,
      preferredAction: h.preferredAction,
      evidenceCount: h.evidenceCount,
      weight: h.weight,
      status: h.status,
    })),
    feedbackCount: feedbackStore.list().length,
  }));
  ipcMain.handle(IPC_CHANNELS.LEARNING_HABIT_UPDATE, (_e, rawReq: unknown) => {
    const req = z
      .object({
        id: z.string().min(1),
        triggerPhrase: z.string().optional(),
        preferredAction: z.string().optional(),
      })
      .parse(rawReq);
    const updated = habitStore.update(req.id, {
      triggerPhrase: req.triggerPhrase,
      preferredAction: req.preferredAction,
    });
    return { ok: Boolean(updated) };
  });
  ipcMain.handle(IPC_CHANNELS.LEARNING_HABIT_DELETE, (_e, rawId: unknown) => {
    const id = z.string().min(1).parse(rawId);
    return { ok: habitStore.delete(id) };
  });
  ipcMain.handle(IPC_CHANNELS.LEARNING_RESET, () => {
    siteCards.resetLearned();
    habitStore.resetAll();
    feedbackStore.clear();
    return { ok: true };
  });

  // Phase 7 Stage 1–4: Awareness, Watchers, Proactive remarks (0 timer screenshots, 0 idle LLM calls)
  const emitProactiveRemark = (remark: import('../shared/types').ProactiveRemarkView) => {
    mainWindow?.webContents.send(IPC_CHANNELS.PROACTIVE_REMARK, remark);
    floatingWindow?.webContents.send(IPC_CHANNELS.PROACTIVE_REMARK, remark);
  };
  let awarenessTimer: ReturnType<typeof setInterval> | null = null;
  let lastClipboardHash = '';
  const runAwarenessTick = async () => {
    const aCfg = configStore.get().awareness;
    const activeWatchers = hub.watchers.list().filter((w) => w.status === 'watching');
    if (!aCfg.enabled && activeWatchers.length === 0) return;
    let onBattery = false;
    let idleSec = 0;
    try {
      onBattery = powerMonitor.isOnBatteryPower();
      idleSec = powerMonitor.getSystemIdleTime();
    } catch {
      // Ignore powerMonitor errors in headless tests
    }
    const wins = await getDriver().listWindows().catch(() => []);
    const active = wins.find((w) => w.isActive) ?? wins[0];
    if (aCfg.enabled && active) {
      const ingest = hub.observer.ingestSample(
        {
          app: active.processName,
          title: active.title,
          isOnBatterySaver: onBattery && idleSec > 180,
        },
        { openProcesses: wins.map((w) => w.processName) },
      );
      if (aCfg.watchClipboard && !ingest.excluded) {
        const clip = clipboard.readText();
        if (clip && clip !== lastClipboardHash) {
          lastClipboardHash = clip;
          hub.observer.recordClipboardEvent(clip);
        }
      }
      if (ingest.hasErrorHint) {
        const out = hub.proactive.emit(
          'error_dialog',
          `${active.processName} mein error dikh raha hai — explain karun?`,
          { speakUpLevel: aCfg.speakUpLevel, isTyping: idleSec < 2 },
          'Explain error',
        );
        if (out.emitted && out.remark) emitProactiveRemark(out.remark);
      }
    }
    if (activeWatchers.length > 0) {
      const state = hub.observer.getState();
      const fired = hub.watchers.tick({
        openWindows: wins.map((w) => ({ title: w.title, processName: w.processName })),
        visibleText: state.isExcluded
          ? ''
          : `${state.keyText}\n${state.events.map((e) => `${e.kind} ${e.label}`).join('\n')}`,
      });
      for (const fw of fired) {
        const out = hub.proactive.emit(
          'watcher',
          `Ho gaya: ${fw.label}${fw.nextAction ? ` — ${fw.nextAction}?` : ''}`,
          { speakUpLevel: aCfg.speakUpLevel, isTyping: idleSec < 2 },
          fw.nextAction,
        );
        if (out.emitted && out.remark) emitProactiveRemark(out.remark);
      }
    }
  };
  const syncAwarenessLoop = () => {
    const enabled = configStore.get().awareness.enabled;
    const hasWatchers = hub.watchers.list().some((w) => w.status === 'watching');
    if (enabled) hub.observer.startDownloadsWatcher();
    else hub.observer.stopDownloadsWatcher();
    if ((enabled || hasWatchers) && !awarenessTimer) {
      awarenessTimer = setInterval(() => {
        void runAwarenessTick();
      }, 2500);
    } else if (!enabled && !hasWatchers && awarenessTimer) {
      clearInterval(awarenessTimer);
      awarenessTimer = null;
    }
  };
  syncAwarenessLoop();
  app.on('will-quit', () => {
    if (awarenessTimer) {
      clearInterval(awarenessTimer);
      awarenessTimer = null;
    }
    hub.observer.stopDownloadsWatcher();
  });

  ipcMain.handle(IPC_CHANNELS.AWARENESS_GET, () => hub.getAwarenessStatus());
  ipcMain.handle(IPC_CHANNELS.AWARENESS_SET_ENABLED, (_e, enabled: unknown) => {
    const next = hub.setAwarenessEnabled(z.boolean().parse(enabled));
    syncAwarenessLoop();
    const updatedCfg = configStore.get();
    mainWindow?.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, updatedCfg);
    floatingWindow?.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, updatedCfg);
    return next;
  });
  ipcMain.handle(IPC_CHANNELS.AWARENESS_CLEAR_SENT, () => {
    hub.clearAwarenessSentLog();
    return { ok: true };
  });
  ipcMain.handle(IPC_CHANNELS.WATCHER_CANCEL, (_e, id: unknown) => {
    const ok = hub.cancelWatcher(z.string().min(1).parse(id));
    syncAwarenessLoop();
    return { ok };
  });
  ipcMain.handle(IPC_CHANNELS.PROACTIVE_SNOOZE, () => {
    hub.snoozeProactive();
    return { ok: true };
  });
  const listRecordedTestIds = (): string[] => {
    if (!fs.existsSync(testSetDir)) return [];
    return fs
      .readdirSync(testSetDir)
      .filter((f) => /\.(wav|webm)$/i.test(f))
      .map((f) => f.replace(/\.(wav|webm)$/i, ''));
  };
  ipcMain.handle(IPC_CHANNELS.VOICE_TESTSET_LIST, () => listRecordedTestIds());
  ipcMain.handle(IPC_CHANNELS.VOICE_TESTSET_SAVE, (_e, rawReq: unknown) => {
    const req = z
      .object({
        id: z.string().regex(/^[a-z0-9_]+$/i),
        audioBase64: z.string().min(10),
        mimeType: z.string().default('audio/webm'),
      })
      .parse(rawReq);
    fs.mkdirSync(testSetDir, { recursive: true });
    const ext = req.mimeType.includes('wav') ? '.wav' : '.webm';
    fs.writeFileSync(path.join(testSetDir, `${req.id}${ext}`), Buffer.from(req.audioBase64, 'base64'));
    return { ok: true, recordedIds: listRecordedTestIds() };
  });
  ipcMain.handle(IPC_CHANNELS.VOICE_CALIBRATE_MIC, () => {
    if (!audioHostWindow || audioHostWindow.isDestroyed()) audioHostWindow = createAudioHostWindow();
    audioHostWindow.webContents.send(IPC_CHANNELS.VOICE_START_CAPTURE, 'calibrate');
    return {
      ok: true,
      noiseFloor: configStore.get().voice.noiseFloor,
      advice: 'Calibrating noise floor for 3 seconds. Keep room quiet.',
    };
  });
  ipcMain.handle(IPC_CHANNELS.VOICE_SPEAK_SAMPLE, async (_e, rawReq: unknown) => {
    const req = z
      .object({
        text: z.string().min(1),
        lang: z.enum(['hi', 'hinglish', 'en']),
        persona: z.enum(['zyp-pro', 'zyp-warm', 'zyp-crisp']).optional(),
        ttsEngine: z.enum(['auto', 'gemini', 'os']).optional(),
      })
      .parse(rawReq);
    const vCfg = configStore.get().voice;
    const res = await tts.speak(req.text, {
      language: req.lang,
      persona: req.persona ?? vCfg.persona,
      ttsEngine: req.ttsEngine ?? vCfg.ttsEngine,
      ttsModel: vCfg.ttsModel,
      perLanguageVoices: vCfg.perLanguageVoices,
      saveLabel: `sample_${req.lang}_${req.persona ?? vCfg.persona}`,
    });
    return {
      ok: res.mode !== 'skipped',
      wavBase64: res.wavBuffer?.toString('base64'),
      voiceUsed: res.voiceUsed,
    };
  });
  ipcMain.handle(IPC_CHANNELS.VOICE_PARTIAL_TRANSCRIBE, async (_e, rawReq: unknown) => {
    const req = z
      .object({
        audioBase64: z.string(),
        mimeType: z.string().default('audio/webm'),
        sessionId: z.number().int().min(0),
      })
      .parse(rawReq);
    if (!voiceCaptureActive || req.sessionId < currentVoiceSessionId) {
      return { ok: false, text: '' };
    }
    currentVoiceSessionId = req.sessionId;
    const data = Buffer.from(req.audioBase64, 'base64');
    if (data.byteLength < 500) {
      return { ok: false, text: '' };
    }
    activePartialAbort?.abort();
    const controller = new AbortController();
    activePartialAbort = controller;
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const preferredLang = configStore.get().voice.preferredLanguage;
      const sttRes = await stt.transcribe(
        { data, mimeType: req.mimeType, filename: 'partial.webm' },
        { language: preferredLang, signal: controller.signal },
      );
      if (controller.signal.aborted || !voiceCaptureActive || req.sessionId < currentVoiceSessionId) {
        return { ok: false, text: '' };
      }
      const text = sttRes.transcript?.text?.trim() ?? '';
      if (!text) return { ok: false, text: '' };
      const check = filterWhisperHallucination({
        text,
        durationMs: 600,
        noSpeechProb: sttRes.transcript?.noSpeechProb,
        avgLogProb: sttRes.transcript?.avgLogProb,
        compressionRatio: sttRes.transcript?.compressionRatio,
        language: preferredLang,
      });
      if (!check.keep) return { ok: false, text: '' };
      broadcastPartialText({ text, isFinal: false, sessionId: req.sessionId });
      return { ok: true, text };
    } catch (err) {
      if (isInternalCancel(err)) return { ok: false, text: '' };
      return { ok: false, text: '' };
    } finally {
      clearTimeout(timer);
      if (activePartialAbort === controller) activePartialAbort = null;
    }
  });
  ipcMain.handle(IPC_CHANNELS.VOICE_AUDIO_SUBMIT, async (_e, rawReq: unknown) => {
    const req = z
      .object({
        audioBase64: z.string(),
        mimeType: z.string().default('audio/webm'),
        durationMs: z.number().min(0),
        rmsLevel: z.number().min(0),
        noiseFloor: z.number().min(0),
        sessionId: z.number().int().min(0).optional(),
      })
      .parse(rawReq);
    const wasActive = voiceCaptureActive;
    voiceCaptureActive = false;
    voiceCaptureSource = 'unknown';
    activePartialAbort?.abort();
    activePartialAbort = null;
    if (req.sessionId !== undefined && req.sessionId >= currentVoiceSessionId) {
      currentVoiceSessionId = req.sessionId + 1;
    } else {
      currentVoiceSessionId += 1;
    }
    syncKillSwitchHotkey();
    const lowMic = req.rmsLevel < Math.max(0.008, req.noiseFloor * 1.1);
    const speechDetected = !lowMic && req.durationMs >= 350;
    if (!speechDetected) {
      const reason = lowMic ? 'Low volume — mic bahut dheema hai' : 'Too short (<350ms blip)';
      audioDiagnostics.unshift({
        id: `seg_${Date.now()}`,
        timestamp: new Date().toISOString(),
        durationMs: req.durationMs,
        rmsLevel: req.rmsLevel,
        noiseFloor: req.noiseFloor,
        speechDetected: false,
        sttText: '',
        filteredReason: reason,
        lowMicWarning: lowMic,
      });
      if (audioDiagnostics.length > 10) audioDiagnostics.length = 10;
      broadcastPartialText({ text: '', isFinal: true, sessionId: req.sessionId });
      broadcastStatus({ phase: 'idle', message: reason });
      return { ok: false, text: '', filteredReason: reason };
    }
    if (!wasActive) {
      const reason = 'Ignored unsolicited audio (no active mic capture)';
      audioDiagnostics.unshift({
        id: `seg_${Date.now()}`,
        timestamp: new Date().toISOString(),
        durationMs: req.durationMs,
        rmsLevel: req.rmsLevel,
        noiseFloor: req.noiseFloor,
        speechDetected: false,
        sttText: '',
        filteredReason: reason,
      });
      if (audioDiagnostics.length > 10) audioDiagnostics.length = 10;
      return { ok: false, text: '', filteredReason: reason };
    }

    broadcastStatus({ phase: 'transcribing', message: 'Processing speech…' });
    try {
      const preferredLang = configStore.get().voice.preferredLanguage;
      const recentCommands = sessions.getRecentTasks().slice(0, 5).map((t) => t.command);
      const openTitles = await getDriver()
        .listWindows()
        .then((ws) => ws.map((w) => w.title))
        .catch(() => [] as string[]);
      const sttCtx = {
        brandName: BRAND.name,
        openWindows: openTitles,
        recentCommands,
        siteNames: ['Google', 'YouTube', 'Gmail', 'Drive', 'Docs', 'WhatsApp', 'LinkedIn', 'GitHub', 'Amazon', 'Flipkart', 'IRCTC', 'DigiLocker', 'Passport Seva', 'Income Tax'],
      };
      const sttPrompt = buildSttVocabularyPrompt(sttCtx);
      const sttRes = await stt.transcribe(
        { data: Buffer.from(req.audioBase64, 'base64'), mimeType: req.mimeType, filename: 'orb.webm' },
        { language: preferredLang, prompt: sttPrompt },
      );
      const rawText = sttRes.transcript?.text?.trim() ?? '';
      if (isVoiceStopPhrase(rawText)) {
        pendingVoiceClarification = null;
        conversationActive = false;
        autoSleepController?.stop();
        tts.stop();
        sessions.stop();
        broadcastPartialText({ text: '', isFinal: true, sessionId: req.sessionId });
        broadcastStatus({ phase: 'aborted', message: 'Stopped' });
        return { ok: true, text: rawText, filteredReason: 'stop-word' };
      }
      if (isSleepPhrase(rawText)) {
        pendingVoiceClarification = null;
        conversationActive = false;
        autoSleepController?.stop();
        broadcastPartialText({ text: '', isFinal: true, sessionId: req.sessionId });
        const bye =
          preferredLang === 'hi'
            ? 'ठीक है, जब चाहिए तब Hey Zyp बोलिए।'
            : preferredLang === 'en'
              ? 'Okay, going quiet. Say Hey Zyp whenever you need me.'
              : 'Theek hai, jab chahiye tab Hey Zyp bolo.';
        broadcastStatus({ phase: 'idle', message: bye });
        if (configStore.get().voice.ttsEnabled) {
          const vCfg = configStore.get().voice;
          void tts.speak(bye, {
            persona: vCfg.persona,
            ttsEngine: vCfg.ttsEngine,
            ttsModel: vCfg.ttsModel,
            language: preferredLang === 'auto' ? undefined : preferredLang,
          });
        }
        return { ok: true, text: rawText, filteredReason: 'sleep-word' };
      }
      const addressedCheck = isAddressedToAssistant(rawText, {
        inFollowUpWindow: Date.now() - lastReplyFinishedAt <= 12_000,
        noSpeechProb: sttRes.transcript?.noSpeechProb,
        avgLogProb: sttRes.transcript?.avgLogProb,
      });
      if (!addressedCheck.addressed) {
        broadcastPartialText({ text: '', isFinal: true, sessionId: req.sessionId });
        broadcastStatus({ phase: 'idle', message: "Didn't catch that — tap or say Hey Zyp" });
        if (conversationActive) void reopenMicAfterSpeech();
        return { ok: false, text: rawText, filteredReason: addressedCheck.reason };
      }
      autoSleepController?.touch();
      const check = filterWhisperHallucination({
        text: rawText,
        durationMs: req.durationMs,
        noSpeechProb: sttRes.transcript?.noSpeechProb,
        avgLogProb: sttRes.transcript?.avgLogProb,
        compressionRatio: sttRes.transcript?.compressionRatio,
        language: preferredLang,
      });
      if (!check.keep) {
        audioDiagnostics.unshift({
          id: `seg_${Date.now()}`,
          timestamp: new Date().toISOString(),
          durationMs: req.durationMs,
          rmsLevel: req.rmsLevel,
          noiseFloor: req.noiseFloor,
          speechDetected: true,
          sttText: rawText,
          filteredReason: check.reason,
        });
        if (audioDiagnostics.length > 10) audioDiagnostics.length = 10;
        broadcastPartialText({ text: '', isFinal: true, sessionId: req.sessionId });
        broadcastStatus({ phase: 'idle', message: `Didn't catch clear speech (${check.reason})` });
        return { ok: false, text: rawText, filteredReason: check.reason };
      }

      // Handle reply to a pending "Matlab X?" clarification before routing anew
      if (pendingVoiceClarification && Date.now() < pendingVoiceClarification.expiresAt) {
        if (isAffirmativeReply(rawText)) {
          const confirmed = pendingVoiceClarification.suggested;
          pendingVoiceClarification = null;
          broadcastPartialText({ text: confirmed, isFinal: true, sessionId: req.sessionId });
          broadcastStatus({ phase: 'thinking', message: 'Working on it…' });
          const summary = await hub.orchestrateCommand(confirmed);
          broadcastStatus({
            phase: summary.status === 'completed' ? 'done' : 'error',
            message: summary.summary,
          });
          return { ok: summary.status === 'completed', text: confirmed, profileId: summary.profileId, result: summary.summary };
        }
        if (isNegativeReply(rawText)) {
          pendingVoiceClarification = null;
          const msg = preferredLang === 'hi' ? 'ठीक है, रद्द कर दिया।' : preferredLang === 'en' ? 'Okay, skipped.' : 'Theek hai, cancel kar diya.';
          broadcastStatus({ phase: 'done', message: msg });
          return { ok: true, text: rawText, result: msg };
        }
        pendingVoiceClarification = null;
      }

      const repaired = repairTranscriptWithContext(rawText, sttCtx);
      const text = repaired.text;
      const conf = assessTranscriptConfidence({
        noSpeechProb: sttRes.transcript?.noSpeechProb,
        avgLogProb: sttRes.transcript?.avgLogProb,
        repairs: repaired.repairs,
      });
      if (conf === 'low' && isImpactfulActionText(text)) {
        const langKey = preferredLang === 'hi' ? 'hi' : preferredLang === 'en' ? 'en' : 'hinglish';
        const question = buildClarifyQuestion(text, langKey);
        pendingVoiceClarification = { suggested: text, expiresAt: Date.now() + 25_000 };
        broadcastPartialText({ text, isFinal: true, sessionId: req.sessionId });
        broadcastStatus({ phase: 'done', message: question });
        return { ok: true, text, result: question };
      }

      broadcastPartialText({ text, isFinal: true, sessionId: req.sessionId });
      broadcastStatus({ phase: 'thinking', message: 'Working on it…' });
      const summary = await hub.orchestrateCommand(text);
      audioDiagnostics.unshift({
        id: `seg_${Date.now()}`,
        timestamp: new Date().toISOString(),
        durationMs: req.durationMs,
        rmsLevel: req.rmsLevel,
        noiseFloor: req.noiseFloor,
        speechDetected: true,
        sttText: text,
        profileId: summary.profileId,
        result: summary.summary,
      });
      if (audioDiagnostics.length > 10) audioDiagnostics.length = 10;
      broadcastStatus({
        phase: summary.status === 'completed' ? 'done' : 'error',
        message: summary.summary,
      });
      return {
        ok: summary.status === 'completed',
        text,
        profileId: summary.profileId,
        result: summary.summary,
      };
    } catch (err) {
      const langKey = configStore.get().voice.preferredLanguage === 'hi' ? 'hi' : configStore.get().voice.preferredLanguage === 'en' ? 'en' : 'hinglish';
      const shown = presentFailure(err, { language: langKey });
      broadcastPartialText({ text: '', isFinal: true, sessionId: req.sessionId });
      broadcastStatus({ phase: 'error', message: shown.message });
      return { ok: false, text: '', filteredReason: shown.message };
    }
  });
  ipcMain.handle(IPC_CHANNELS.FLOATING_TOGGLE, () => {
    markSelfUiInteraction();
    toggleFloating();
  });
  ipcMain.handle(IPC_CHANNELS.FLOATING_SHOW, () => {
    markSelfUiInteraction();
    if (!floatingWindow) floatingWindow = createFloatingWindow(configStore);
    floatingWindow.showInactive();
  });
  ipcMain.handle(IPC_CHANNELS.FLOATING_HIDE, () => {
    markSelfUiInteraction();
    if (voiceCaptureActive && voiceCaptureSource === 'floating') {
      cancelActiveVoiceCapture('Mic stopped when bar was hidden');
    }
    if (isDebugRigEnabled()) debugRig.recordEvent('widget:hidden');
    floatingWindow?.hide();
  });
  ipcMain.handle(IPC_CHANNELS.WIDGET_MOVE_TO, (_e, rawX: unknown, rawY: unknown) => {
    markSelfUiInteraction();
    if (!floatingWindow) return { x: 0, y: 0 };
    const x = z.number().parse(rawX);
    const y = z.number().parse(rawY);
    const b = applyFloatingBounds(floatingWindow, floatingMode, x, y);
    return { x: b.x, y: b.y };
  });
  ipcMain.handle(IPC_CHANNELS.WIDGET_MOVE_BY, (_e, dx: unknown, dy: unknown) => {
    markSelfUiInteraction();
    if (!floatingWindow) return;
    applyFloatingBounds(
      floatingWindow,
      floatingMode,
      floatingPos.x + z.number().parse(dx),
      floatingPos.y + z.number().parse(dy),
    );
  });
  ipcMain.handle(IPC_CHANNELS.WIDGET_SNAP, () => {
    markSelfUiInteraction();
    if (!floatingWindow) return { x: 0, y: 0 };
    const { width } = getModeSize(floatingMode);
    const display = screen.getDisplayNearestPoint({ x: floatingPos.x, y: floatingPos.y });
    const wa = display.workArea;
    const midX = wa.x + wa.width / 2;
    const snapX =
      floatingPos.x + width / 2 < midX
        ? wa.x + WIDGET_GEOMETRY.edgeMargin
        : wa.x + wa.width - width - WIDGET_GEOMETRY.edgeMargin;
    const b = applyFloatingBounds(floatingWindow, floatingMode, snapX, floatingPos.y);
    configStore.update({
      widgetPosition: {
        ...configStore.get().widgetPosition,
        [String(display.id)]: { x: b.x, y: b.y },
      },
    });
    return { x: b.x, y: b.y };
  });
  ipcMain.handle(IPC_CHANNELS.WIDGET_SET_EXPANDED, (_e, expanded: unknown) => {
    markSelfUiInteraction();
    if (!floatingWindow) return;
    const isExp = z.boolean().parse(expanded);
    const nextMode = isExp ? 'bar' : 'orb';
    applyFloatingBounds(floatingWindow, nextMode, floatingPos.x, floatingPos.y);
    floatingWindow.setFocusable(isExp);
    floatingWindow.webContents.send(IPC_CHANNELS.WIDGET_EXPANDED_SYNC, isExp);
    if (isDebugRigEnabled()) debugRig.recordEvent(isExp ? 'widget:expand' : 'widget:collapse');
  });
  ipcMain.handle(IPC_CHANNELS.WIDGET_SET_DRAWER, (_e, open: unknown) => {
    markSelfUiInteraction();
    if (!floatingWindow) return;
    const isOpen = z.boolean().parse(open);
    applyFloatingBounds(floatingWindow, isOpen ? 'drawer' : 'bar', floatingPos.x, floatingPos.y);
  });
  ipcMain.handle(IPC_CHANNELS.DEBUG_WIDGET_STATE, () => {
    if (!isDebugRigEnabled() || !floatingWindow) {
      return {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        scaleFactor: 1,
        visible: false,
        focusable: false,
        expanded: false,
        drawerOpen: false,
        workArea: { x: 0, y: 0, width: 0, height: 0 },
      };
    }
    const display = screen.getDisplayNearestPoint({ x: floatingPos.x, y: floatingPos.y });
    const size = getModeSize(floatingMode);
    return {
      x: floatingPos.x,
      y: floatingPos.y,
      width: size.width,
      height: size.height,
      scaleFactor: display.scaleFactor,
      visible: floatingWindow.isVisible(),
      focusable: floatingWindow.isFocusable(),
      expanded: floatingMode !== 'orb',
      drawerOpen: floatingMode === 'drawer',
      workArea: display.workArea,
    };
  });
  ipcMain.handle(IPC_CHANNELS.DEBUG_EVENTS_GET, () =>
    isDebugRigEnabled() ? debugRig.getEvents() : [],
  );
  ipcMain.on(IPC_CHANNELS.DEBUG_RECORD_EVENT, (_e, name: unknown, detail: unknown) => {
    if (isDebugRigEnabled() && typeof name === 'string') {
      debugRig.recordEvent(name, typeof detail === 'object' && detail ? (detail as Record<string, unknown>) : undefined);
    }
  });
  ipcMain.handle(IPC_CHANNELS.WIDGET_SHOW_MENU, () => {
    if (!floatingWindow) return;
    const cfg = configStore.get();
    const menu = Menu.buildFromTemplate([
      {
        label: 'Voice: Push-to-talk',
        type: 'radio',
        checked: cfg.voice.mode === 'ptt',
        click: () => {
          broadcastConfigUpdated(configStore.update({ voice: { ...configStore.get().voice, mode: 'ptt' } }));
        },
      },
      {
        label: 'Voice: Wake word',
        type: 'radio',
        checked: cfg.voice.mode === 'wake',
        click: () => {
          broadcastConfigUpdated(configStore.update({ voice: { ...configStore.get().voice, mode: 'wake' } }));
        },
      },
      {
        label: 'Voice: Auto conversation',
        type: 'radio',
        checked: cfg.voice.mode === 'auto',
        click: () => {
          broadcastConfigUpdated(configStore.update({ voice: { ...configStore.get().voice, mode: 'auto' } }));
        },
      },
      { type: 'separator' },
      {
        label: cfg.voice.muted ? 'Unmute microphone' : 'Mute microphone',
        click: () => {
          broadcastConfigUpdated(configStore.update({ voice: { ...configStore.get().voice, muted: !configStore.get().voice.muted } }));
        },
      },
      {
        label: cfg.useMockDesktop ? 'Switch to Real Desktop' : 'Switch to Mock Desktop',
        click: () => {
          broadcastConfigUpdated(configStore.update({ useMockDesktop: !configStore.get().useMockDesktop }));
        },
      },
      { type: 'separator' },
      {
        label: 'Open Dashboard',
        click: () => {
          if (!mainWindow) mainWindow = createDashboardWindow();
          mainWindow.show();
          mainWindow.focus();
        },
      },
      { label: 'Quit Zyp', click: () => app.quit() },
    ]);
    menu.popup({ window: floatingWindow });
  });
  ipcMain.handle(IPC_CHANNELS.DASHBOARD_OPEN, () => {
    if (!mainWindow) mainWindow = createDashboardWindow();
    mainWindow.show();
    mainWindow.focus();
  });

  // Global hotkeys (kill switch Escape is ONLY registered dynamically while capture/task/TTS is active)
  const hotkeys = configStore.get().hotkeys;
  killSwitchHotkey = hotkeys.killSwitch;
  onKillSwitchPressed = () => {
    cancelPendingLiveConfirmations();
    liveSession.interrupt('esc-kill-switch');
    cancelActiveVoiceCapture();
    tts.stop();
    sessions.stop();
  };
  try {
    globalShortcut.register(hotkeys.floatingBar, toggleFloating);
    globalShortcut.register(hotkeys.pushToTalk, () => pttEngine.trigger());
  } catch (err) {
    logger.warn({ err }, 'One or more global shortcuts failed to register');
  }

  // System tray
  try {
    const icon = nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip(BRAND.name);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: `Open ${BRAND.name}`,
          click: () => {
            if (!mainWindow) mainWindow = createDashboardWindow();
            mainWindow.show();
          },
        },
        { label: 'Toggle Floating Bar', click: toggleFloating },
        {
          label: 'Stop Active Task',
          click: () => {
            tts.stop();
            sessions.stop();
          },
        },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
      ]),
    );
  } catch {
    // Tray icon creation may fail on headless environments
  }

  audioHostWindow = createAudioHostWindow();
  mainWindow = createDashboardWindow();
  floatingWindow = createFloatingWindow(configStore);
  screen.on('display-metrics-changed', () => {
    if (floatingWindow && !floatingWindow.isDestroyed()) {
      applyFloatingBounds(floatingWindow, floatingMode, floatingPos.x, floatingPos.y);
    }
  });

  // Pre-warm persistent Gemini Live session in background when Gemini key exists
  if (liveSession.hasApiKey()) {
    void liveSession.connect().catch(() => {
      // Quiet fallback stays ready if network is offline
    });
  }

  // First-run non-blocking auto Refresh -> Probe -> Auto-configure when at least one real key exists
  if (hasRealProviderKey() && !configStore.get().chainsAutoConfigured) {
    void (async () => {
      try {
        broadcastStatus({ phase: 'observing', message: 'Auto-configuring providers (first run)...' });
        await refreshProviderModels({
          adapters: [...adapters.values()].filter((a) => a.id !== 'mock'),
          registry,
          router,
          onProgress: (evt) => broadcastRefreshProgress(evt),
        });
        const probeRes = await probeProviderCapabilities({
          adapters,
          registry,
          router,
          hasKey: (pid) => Boolean(secretStore.get(pid)),
        });
        lastProbeResults = probeRes.results;
        const autoChains = buildAutoChains(probeRes.results, configStore.get().chains);
        configStore.update({ chains: autoChains, chainsAutoConfigured: true });
        broadcastStatus({
          phase: 'idle',
          message: `Auto-configured chains from ${probeRes.results.filter((r) => r.ok).length} verified model(s).`,
        });
      } catch (err) {
        logger.warn({ err }, 'First-run auto-configure skipped');
      }
    })();
  }
}

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection');
});

void app.whenReady().then(() => {
  void bootstrap();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createDashboardWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  tray?.destroy();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
