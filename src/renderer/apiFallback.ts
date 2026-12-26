import type { ZypApi, SecretStatusMap } from '@shared/ipc';
import type { AppConfig } from '@shared/schemas';
import type {
  AgentStatusEvent,
  CapabilityDescriptor,
  MemoryStateView,
  ModelInfo,
  ProviderRefreshProgressEvent,
  RoutineView,
  TaskSummary,
} from '@shared/types';
import defaultConfig from '../../config/providers.default.json';

export function createBrowserFallbackApi(): ZypApi {
  let config = defaultConfig as unknown as AppConfig;
  const listeners = new Set<(evt: AgentStatusEvent) => void>();
  const refreshListeners = new Set<(evt: ProviderRefreshProgressEvent) => void>();
  const tasks: TaskSummary[] = [];
  let workspaces: string[] = [];
  let routines: RoutineView[] = [];
  let capabilities: CapabilityDescriptor[] = [
    {
      name: 'open_app',
      description: 'Open a desktop application',
      riskLevel: 'low',
      examples: ['open notepad', 'calculator kholo'],
      platforms: ['all'],
      enabled: true,
    },
    {
      name: 'close_window',
      description: 'Close a window gracefully (WM_CLOSE)',
      riskLevel: 'medium',
      examples: ['notepad band karo'],
      platforms: ['all'],
      enabled: true,
    },
  ];
  let memoryState: MemoryStateView = {
    enabled: false,
    entryCount: 0,
    retentionDays: 90,
    maxBytes: 5 * 1024 * 1024,
    excludedDomains: ['bank', 'incometax.gov.in'],
    excludedApps: ['1password', 'bitwarden'],
  };
  let sikhaoRecording = false;
  let models: ModelInfo[] = [
    {
      id: 'mock-vision-tools-v1',
      providerId: 'mock',
      name: 'Mock Vision + Tools',
      capabilities: ['text', 'vision', 'tools', 'json'],
      source: 'seed',
    },
  ];
  const secrets: SecretStatusMap = {
    groq: { configured: false, masked: '' },
    gemini: { configured: false, masked: '' },
    openrouter: { configured: false, masked: '' },
    'openai-compat': { configured: false, masked: '' },
    anthropic: { configured: false, masked: '' },
    deepseek: { configured: false, masked: '' },
    ollama: { configured: true, masked: 'local' },
    mock: { configured: true, masked: 'built-in' },
  };

  return {
    ping: async () => ({
      ok: false,
      electronVersion: 'browser-preview',
      preloadLoaded: false,
      timestamp: new Date().toISOString(),
    }),
    runSelfCheck: async () => ({
      ok: false,
      driverMode: 'Mock',
      steps: [{ name: 'Bridge check', ok: false, detail: 'Browser preview — not connected' }],
    }),
    getConfig: async () => config,
    updateConfig: async (patch) => {
      config = { ...config, ...patch };
      return config;
    },
    exportConfig: async () => JSON.stringify(config, null, 2),
    importConfig: async (json) => {
      config = JSON.parse(json) as AppConfig;
      return config;
    },
    setSecret: async (id, key) => {
      secrets[id] = { configured: Boolean(key), masked: key ? '****' : '' };
      return { ...secrets };
    },
    getSecretStatus: async () => ({ ...secrets }),
    clearSecret: async (id) => {
      secrets[id] = { configured: false, masked: '' };
      return { ...secrets };
    },
    checkProviderHealth: async (providerId) => ({
      ok: providerId === 'mock',
      providerId,
      latencyMs: 1,
      message: providerId === 'mock' ? 'Mock ready' : 'Electron main process required',
      checkedAt: new Date().toISOString(),
    }),
    refreshModels: async (providerId) => {
      const targetIds = providerId ? [providerId] : (['mock'] as const);
      const results = targetIds.map((pid) => {
        const res = {
          providerId: pid,
          ok: pid === 'mock',
          foundCount: pid === 'mock' ? models.filter((m) => m.providerId === 'mock').length : 0,
          shownCount: models.filter((m) => m.providerId === pid).length,
          pagesFetched: pid === 'mock' ? 1 : 0,
          latencyMs: 1,
          cacheBypassed: true,
          error: pid === 'mock' ? undefined : 'Electron main process required',
        };
        refreshListeners.forEach((fn) =>
          fn({ providerId: pid, status: res.ok ? 'done' : 'error', result: res }),
        );
        return res;
      });
      return { models: [...models], results };
    },
    onRefreshProgress: (cb) => {
      refreshListeners.add(cb);
      return () => refreshListeners.delete(cb);
    },
    listModels: async () => [...models],
    addCustomModel: async (m) => {
      models = [
        ...models.filter((item) => !(item.providerId === m.providerId && item.id === m.id)),
        { ...m, source: 'user' },
      ];
      return [...models];
    },
    probeModels: async () => ({
      results: [],
      probeCallsUsed: 0,
      maxProbeCalls: 20,
      rateLimitedProviders: [],
    }),
    autoConfigureChains: async () => config,
    copyDiagnostics: async () => JSON.stringify({ app: 'Zyp', mode: 'browser-preview' }, null, 2),
    updateChain: async (key, entries) => {
      config = { ...config, chains: { ...config.chains, [key]: entries } };
      return config;
    },
    runCommand: async (command) => {
      const summary: TaskSummary = {
        id: `preview_${tasks.length + 1}`,
        command,
        status: 'completed',
        summary: `Preview mode completed: ${command}`,
        steps: 1,
        providerId: 'mock',
        modelId: 'mock-vision-tools-v1',
        driverMode: 'Mock',
        executionPath: 'fast',
        profileId: 'operator',
        assumptions: ['Browser preview mode (not connected to desktop)'],
        tokensByLevel: { level0: 0, level1: 0, level2: 0, level3: 0 },
        report: { done: [command], notDone: [], why: 'Preview simulation', whatITried: ['mock'] },
        verdict: 'Done (Mock)',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
      tasks.unshift(summary);
      listeners.forEach((fn) => fn({ phase: 'done', message: summary.summary }));
      return summary;
    },
    stopAgent: async () => {
      listeners.forEach((fn) => fn({ phase: 'aborted', message: 'Stopped.' }));
    },
    respondConfirmation: async () => undefined,
    listAgents: async () => [
      {
        id: 'operator',
        name: 'Operator',
        systemPrompt: 'Desktop automation agent',
        allowedTools: ['open_app', 'close_window', 'type', 'key'],
        budgets: { steps: 25, timeMs: 120000, tokens: 100000 },
        preferredModelTier: 'planner',
        perceptionLevels: [0, 1, 2, 3],
      },
    ],
    listCapabilities: async () => [...capabilities],
    toggleCapability: async (name, enabled) => {
      capabilities = capabilities.map((c) => (c.name === name ? { ...c, enabled } : c));
      return [...capabilities];
    },
    getQuotaSnapshot: async () => ({
      updatedAt: new Date().toISOString(),
      buckets: [],
      pausedTasks: 0,
      totalTokensToday: 0,
    }),
    getSpendSnapshot: async () => ({
      dayKey: new Date().toISOString().slice(0, 10),
      monthKey: new Date().toISOString().slice(0, 7),
      dailyUsd: {},
      monthlyUsd: {},
    }),
    getLatencyStats: async () => ({
      stt: { count: 0, p50: 0, p95: 0 },
      understand: { count: 0, p50: 0, p95: 0 },
      plan: { count: 0, p50: 0, p95: 0 },
      tool: { count: 0, p50: 0, p95: 0 },
      verify: { count: 0, p50: 0, p95: 0 },
      total: { count: 0, p50: 0, p95: 0 },
    }),
    onConfigUpdated: () => () => undefined,
    getMemoryTiers: async () => ({
      working: {},
      episodic: [],
      semantic: [],
      skills: [],
      goalStack: [],
    }),
    addMemoryFact: async () => ({
      stored: false,
      snapshot: { working: {}, episodic: [], semantic: [], skills: [], goalStack: [] },
    }),
    forgetMemoryFact: async () => ({
      working: {},
      episodic: [],
      semantic: [],
      skills: [],
      goalStack: [],
    }),
    forgetAllMemoryTiers: async () => ({
      working: {},
      episodic: [],
      semantic: [],
      skills: [],
      goalStack: [],
    }),
    exportMemoryTiers: async () => JSON.stringify({ version: 1, episodic: [], semantic: [], skills: [] }, null, 2),
    createOfficeTable: async (req) => ({
      ok: true,
      outputPath: req.fileName,
      sizeBytes: 0,
      headers: req.headers,
      rowCount: req.rows.length,
      formulas: [],
      message: 'Preview mode — run inside Electron to write .xlsx files',
    }),
    createWriterDraft: async (req) => ({
      subject: req.purpose,
      body: `Draft for: ${req.purpose}`,
      sendBlocked: true,
    }),
    listRoutines: async () => [...routines],
    saveRoutine: async (name, triggerPhrase, goal, commands) => {
      routines = [
        ...routines,
        {
          id: `rtn_${Date.now()}`,
          name,
          triggerPhrase,
          goal,
          stepCount: commands.length,
          createdAt: new Date().toISOString(),
        },
      ];
      return [...routines];
    },
    deleteRoutine: async (id) => {
      routines = routines.filter((r) => r.id !== id);
      return [...routines];
    },
    runRoutine: async (id) => {
      const r = routines.find((x) => x.id === id);
      return {
        id: `rtn_run_${Date.now()}`,
        command: r?.name ?? id,
        status: 'completed',
        summary: `Preview routine executed: ${r?.name ?? id}`,
        steps: r?.stepCount ?? 0,
        driverMode: 'Mock',
        executionPath: 'plan',
        profileId: 'operator',
        verdict: 'Done (Mock)',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
    },
    getWorkspaces: async () => [...workspaces],
    setWorkspaces: async (folders) => {
      workspaces = [...folders];
      return [...workspaces];
    },
    getMemoryState: async () => ({ ...memoryState }),
    setMemoryEnabled: async (enabled) => {
      memoryState = { ...memoryState, enabled };
      return { ...memoryState };
    },
    searchMemory: async () => [],
    deleteAllMemory: async () => {
      memoryState = { ...memoryState, entryCount: 0 };
      return { ...memoryState };
    },
    getAttemptLogs: async () => [],
    getAuditLogs: async () => [],
    getRecentTasks: async () => [...tasks],
    getTaskJournals: async () => [],
    resumeTaskJournal: async (id) => ({
      id,
      command: `Resume ${id}`,
      status: 'completed',
      summary: 'Browser preview resume',
      steps: 1,
      driverMode: 'Mock',
      verdict: 'Done (Mock)',
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
    }),
    getSikhaoStatus: async () => ({ recording: sikhaoRecording, actionCount: 0 }),
    startSikhao: async () => {
      sikhaoRecording = true;
      return { recording: true, actionCount: 0 };
    },
    stopSikhao: async (goal, triggerPhrase) => {
      sikhaoRecording = false;
      if (!goal) return null;
      const item: RoutineView = {
        id: `sikhao_${Date.now()}`,
        name: goal,
        triggerPhrase: triggerPhrase ?? goal.toLowerCase(),
        goal,
        stepCount: 0,
        createdAt: new Date().toISOString(),
      };
      routines = [...routines, item];
      return item;
    },
    runResearch: async (req) => ({
      ok: true,
      outputDir: req.outputDir ?? 'preview-research',
      pptxPath: 'preview-research/presentation.pptx',
      notesPath: 'preview-research/notes.md',
      sourcesPath: 'preview-research/sources.md',
      slidesWritten: req.slideCount ?? 5,
      warnings: ['Browser preview — run inside Electron to write files'],
      message: 'Preview mode simulated research deck',
    }),
    analyzeGovPage: async (url) => ({
      url,
      language: 'en',
      trust: {
        official: url.includes('.gov.in') || url.includes('.nic.in'),
        level: url.includes('.gov.in') || url.includes('.nic.in') ? 'official' : 'warning',
        hostname: url,
        message: 'Browser preview trust check',
      },
      fields: [],
      neverAutoSubmit: true,
    }),
    runCoderTask: async (req) => ({
      ok: false,
      workspaceDir: req.workspaceDir,
      iterations: 0,
      diff: '',
      message: 'Electron main process required for Coder workspace edits',
    }),
    revertCoderCheckpoint: async () => ({ ok: false, message: 'Electron main process required' }),
    getBrowserStatus: async () => ({ ready: false, channel: 'msedge', profileDir: 'browser-preview' }),
    getVoiceStatus: async () => ({
      activeEngine: 'typed',
      availableEngines: ['typed'],
      micAvailable: false,
      reason: 'Browser preview mode',
    }),
    transcribeAudio: async () => ({ text: '', providerId: 'mock', latencyMs: 1 }),
    runDictation: async () => ({ rawTranscript: '', finalText: '', providerId: 'mock' }),
    stopVoice: async () => undefined,
    startVoiceCapture: async () => undefined,
    stopVoiceCapture: async () => undefined,
    notifyVoiceProcessing: () => undefined,
    onVoiceAudioLevel: () => () => undefined,
    getVoiceDiagnostics: async () => [],
    calibrateMic: async () => ({ ok: false, noiseFloor: 0.006, advice: 'Browser preview — no microphone bridge.' }),
    speakSample: async (req) => ({
      ok: false,
      voiceUsed: { engine: 'none', voice: 'preview', lang: req.lang, persona: req.persona ?? 'zyp-pro' },
    }),
    submitAudioSegment: async () => ({ ok: false, text: '', filteredReason: 'Browser preview mode' }),
    transcribePartialAudio: async () => ({ ok: false, text: '' }),
    onVoicePartialText: () => () => undefined,
    reportAudioPlaybackDone: () => undefined,
    onPlayAudio: () => () => undefined,
    onCaptureControl: () => () => undefined,
    emitAudioLevel: () => undefined,
    recordAudioSegmentDiagnostic: () => undefined,
    onVoiceUsed: () => () => undefined,
    saveVoiceTestClip: async () => ({ ok: false, recordedIds: [] }),
    listVoiceTestClips: async () => [],
    startLiveSession: async () => ({ ok: false, mode: 'fallback', model: 'none', reason: 'Browser preview mode' }),
    stopLiveSession: async () => undefined,
    sendLiveAudioChunk: () => undefined,
    sendLiveSpeechEnd: () => undefined,
    sendLiveText: async () => ({ ok: false, mode: 'fallback', message: 'Browser preview mode' }),
    onLiveAudioOut: () => () => undefined,
    onLiveInterrupt: () => () => undefined,
    onLiveStatus: () => () => undefined,
    onLiveTranscript: () => () => undefined,
    recordTaskFeedback: async () => ({ ok: true }),
    getLearningSnapshot: async () => ({ sites: [], habits: [], feedbackCount: 0 }),
    updateHabit: async () => ({ ok: true }),
    deleteHabit: async () => ({ ok: true }),
    resetLearning: async () => ({ ok: true }),
    getAwarenessStatus: async () => ({
      enabled: false,
      pausedByBackoff: false,
      speakUpLevel: 'important',
      watchClipboard: false,
      activeApp: '',
      activeTitle: '',
      isExcluded: false,
      proactiveTokensToday: 0,
      dailyProactiveTokenCap: 50000,
      modelCallsFromEvents: 0,
      recentEvents: [],
      sentToProvider: [],
      watchers: [],
      lastRemark: null,
      dismissedCounts: {},
    }),
    setAwarenessEnabled: async (enabled) => {
      config = { ...config, awareness: { ...config.awareness, enabled } };
      return {
        enabled,
        pausedByBackoff: false,
        speakUpLevel: config.awareness.speakUpLevel,
        watchClipboard: config.awareness.watchClipboard,
        activeApp: '',
        activeTitle: '',
        isExcluded: false,
        proactiveTokensToday: 0,
        dailyProactiveTokenCap: config.awareness.dailyProactiveTokenCap,
        modelCallsFromEvents: 0,
        recentEvents: [],
        sentToProvider: [],
        watchers: [],
        lastRemark: null,
        dismissedCounts: {},
      };
    },
    clearAwarenessSentLog: async () => ({ ok: true }),
    cancelWatcher: async () => ({ ok: true }),
    snoozeProactive: async () => ({ ok: true }),
    onProactiveRemark: () => () => undefined,
    toggleFloatingBar: async () => undefined,
    showFloatingBar: async () => undefined,
    hideFloatingBar: async () => undefined,
    openDashboard: async () => undefined,
    moveWidgetBy: async () => undefined,
    moveWidgetTo: async (x, y) => ({ x, y }),
    snapWidget: async () => ({ x: 0, y: 0 }),
    setWidgetExpanded: async () => undefined,
    setWidgetDrawer: async () => undefined,
    onWidgetExpandedSync: () => () => undefined,
    showWidgetMenu: async () => undefined,
    debugGetWidgetState: async () => ({
      x: 0,
      y: 0,
      width: 48,
      height: 48,
      scaleFactor: 1,
      visible: false,
      focusable: false,
      expanded: false,
      drawerOpen: false,
      workArea: { x: 0, y: 0, width: 1280, height: 720 },
    }),
    debugGetEvents: async () => [],
    debugRecordEvent: () => undefined,
    onAgentStatus: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
