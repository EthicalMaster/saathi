import type { AppConfig, ChainEntry, ChainKey } from './schemas';
import type {
  ActionAuditEntry,
  AgentProfileDescriptor,
  AgentStatusEvent,
  AttemptLogEntry,
  AudioSegmentDiagnostic,
  AwarenessStatusView,
  BrowserStatusView,
  CapabilityDescriptor,
  CoderRequest,
  CoderResultView,
  HealthStatus,
  LatencyStatsView,
  MemorySearchHitView,
  MemoryStateView,
  MemoryTiersSnapshotView,
  ModelInfo,
  NavigatorAnalysisView,
  OfficeTableResultView,
  ProactiveRemarkView,
  ProbeResponse,
  ProviderId,
  ProviderRefreshProgressEvent,
  QuotaSnapshotView,
  RefreshModelsResponse,
  ResearchRequest,
  ResearchResultView,
  RoutineView,
  SelfCheckResult,
  SikhaoStatusView,
  SpendSnapshotView,
  TaskJournalView,
  TaskSummary,
  WakeStatus,
  WidgetDebugState,
  VoiceUsedInfo,
  WriterDraftResultView,
} from './types';

export const IPC_CHANNELS = {
  APP_PING: 'app:ping',
  APP_SELF_CHECK: 'app:selfCheck',
  CONFIG_GET: 'config:get',
  CONFIG_UPDATE: 'config:update',
  CONFIG_UPDATED: 'config:updated',
  CONFIG_EXPORT: 'config:export',
  CONFIG_IMPORT: 'config:import',
  SECRET_SET: 'secret:set',
  SECRET_STATUS: 'secret:status',
  SECRET_CLEAR: 'secret:clear',
  PROVIDER_HEALTH: 'provider:health',
  PROVIDER_REFRESH_MODELS: 'provider:refreshModels',
  PROVIDER_REFRESH_PROGRESS: 'provider:refreshProgress',
  PROVIDER_LIST_MODELS: 'provider:listModels',
  PROVIDER_ADD_CUSTOM_MODEL: 'provider:addCustomModel',
  PROVIDER_PROBE: 'provider:probe',
  CHAIN_UPDATE: 'chain:update',
  CHAIN_AUTO_CONFIGURE: 'chain:autoConfigure',
  DIAGNOSTICS_COPY: 'diagnostics:copy',
  AGENT_RUN: 'agent:run',
  AGENT_STOP: 'agent:stop',
  AGENT_CONFIRM: 'agent:confirm',
  AGENT_STATUS: 'agent:status',
  AGENTS_LIST: 'agents:list',
  CAPABILITIES_LIST: 'capabilities:list',
  CAPABILITIES_TOGGLE: 'capabilities:toggle',
  QUOTA_GET: 'quota:get',
  SPEND_GET: 'spend:get',
  LATENCY_STATS_GET: 'latency:statsGet',
  ROUTINES_LIST: 'routines:list',
  ROUTINES_SAVE: 'routines:save',
  ROUTINES_DELETE: 'routines:delete',
  ROUTINES_RUN: 'routines:run',
  WORKSPACES_GET: 'workspaces:get',
  WORKSPACES_SET: 'workspaces:set',
  MEMORY_STATE: 'memory:state',
  MEMORY_SET_ENABLED: 'memory:setEnabled',
  MEMORY_SEARCH: 'memory:search',
  MEMORY_DELETE_ALL: 'memory:deleteAll',
  MEMORY_TIERS_GET: 'memory:tiersGet',
  MEMORY_TIERS_ADD_FACT: 'memory:tiersAddFact',
  MEMORY_TIERS_FORGET_FACT: 'memory:tiersForgetFact',
  MEMORY_TIERS_FORGET_ALL: 'memory:tiersForgetAll',
  MEMORY_TIERS_EXPORT: 'memory:tiersExport',
  OFFICE_CREATE_TABLE: 'office:createTable',
  WRITER_DRAFT: 'writer:draft',
  TASKS_GET: 'tasks:get',
  TASKS_JOURNALS_GET: 'tasks:journals',
  TASKS_RESUME: 'tasks:resume',
  SIKHAO_STATUS: 'sikhao:status',
  SIKHAO_START: 'sikhao:start',
  SIKHAO_STOP: 'sikhao:stop',
  RESEARCH_RUN: 'research:run',
  NAVIGATOR_ANALYZE: 'navigator:analyze',
  CODER_RUN: 'coder:run',
  CODER_REVERT: 'coder:revert',
  BROWSER_STATUS: 'browser:status',
  LOGS_GET: 'logs:get',
  AUDIT_GET: 'audit:get',
  VOICE_STATUS: 'voice:status',
  VOICE_TRANSCRIBE: 'voice:transcribe',
  VOICE_DICTATE: 'voice:dictate',
  VOICE_STOP: 'voice:stop',
  VOICE_START_CAPTURE: 'voice:startCapture',
  VOICE_STOP_CAPTURE: 'voice:stopCapture',
  VOICE_CAPTURE_PROCESSING: 'voice:captureProcessing',
  VOICE_AUDIO_LEVEL: 'voice:audioLevel',
  VOICE_DIAGNOSTICS_GET: 'voice:diagnosticsGet',
  VOICE_CALIBRATE_MIC: 'voice:calibrateMic',
  VOICE_SPEAK_SAMPLE: 'voice:speakSample',
  VOICE_PLAY_AUDIO: 'voice:playAudio',
  VOICE_AUDIO_PLAYBACK_DONE: 'voice:audioPlaybackDone',
  VOICE_USED_EVENT: 'voice:usedEvent',
  VOICE_AUDIO_SUBMIT: 'voice:audioSubmit',
  VOICE_PARTIAL_TRANSCRIBE: 'voice:partialTranscribe',
  VOICE_PARTIAL_TEXT: 'voice:partialText',
  VOICE_SEGMENT_RECORD: 'voice:segmentRecord',
  VOICE_TESTSET_SAVE: 'voice:testSetSave',
  VOICE_TESTSET_LIST: 'voice:testSetList',
  LIVE_START: 'live:start',
  LIVE_STOP: 'live:stop',
  LIVE_AUDIO_IN: 'live:audioIn',
  LIVE_SPEECH_END: 'live:speechEnd',
  LIVE_AUDIO_OUT: 'live:audioOut',
  LIVE_INTERRUPT: 'live:interrupt',
  LIVE_TEXT_SEND: 'live:textSend',
  LIVE_STATUS: 'live:status',
  LIVE_TRANSCRIPT: 'live:transcript',
  FEEDBACK_RECORD: 'feedback:record',
  FEEDBACK_LIST: 'feedback:list',
  LEARNING_GET: 'learning:get',
  LEARNING_HABIT_UPDATE: 'learning:habitUpdate',
  LEARNING_HABIT_DELETE: 'learning:habitDelete',
  LEARNING_RESET: 'learning:reset',
  AWARENESS_GET: 'awareness:get',
  AWARENESS_SET_ENABLED: 'awareness:setEnabled',
  AWARENESS_CLEAR_SENT: 'awareness:clearSent',
  WATCHER_CANCEL: 'watcher:cancel',
  PROACTIVE_SNOOZE: 'proactive:snooze',
  PROACTIVE_REMARK: 'proactive:remark',
  FLOATING_TOGGLE: 'floating:toggle',
  FLOATING_SHOW: 'floating:show',
  FLOATING_HIDE: 'floating:hide',
  DASHBOARD_OPEN: 'dashboard:open',
  WIDGET_MOVE_BY: 'widget:moveBy',
  WIDGET_MOVE_TO: 'widget:moveTo',
  WIDGET_SNAP: 'widget:snap',
  WIDGET_SET_EXPANDED: 'widget:setExpanded',
  WIDGET_SET_DRAWER: 'widget:setDrawer',
  WIDGET_EXPANDED_SYNC: 'widget:expandedSync',
  WIDGET_SHOW_MENU: 'widget:showMenu',
  DEBUG_WIDGET_STATE: 'debug:widgetState',
  DEBUG_EVENTS_GET: 'debug:eventsGet',
  DEBUG_RECORD_EVENT: 'debug:recordEvent',
} as const;

export interface SecretStatusMap {
  groq: { configured: boolean; masked: string };
  gemini: { configured: boolean; masked: string };
  openrouter: { configured: boolean; masked: string };
  'openai-compat': { configured: boolean; masked: string };
  anthropic: { configured: boolean; masked: string };
  deepseek: { configured: boolean; masked: string };
  ollama: { configured: boolean; masked: string };
  mock: { configured: boolean; masked: string };
}

export interface AppPingResult {
  ok: boolean;
  electronVersion: string;
  preloadLoaded: boolean;
  timestamp: string;
}

export interface ZypApi {
  ping: () => Promise<AppPingResult>;
  runSelfCheck: () => Promise<SelfCheckResult>;
  getConfig: () => Promise<AppConfig>;
  updateConfig: (patch: Partial<AppConfig>) => Promise<AppConfig>;
  exportConfig: () => Promise<string>;
  importConfig: (json: string) => Promise<AppConfig>;
  setSecret: (providerId: ProviderId, key: string) => Promise<SecretStatusMap>;
  getSecretStatus: () => Promise<SecretStatusMap>;
  clearSecret: (providerId: ProviderId) => Promise<SecretStatusMap>;
  checkProviderHealth: (providerId: ProviderId) => Promise<HealthStatus>;
  refreshModels: (providerId?: ProviderId) => Promise<RefreshModelsResponse>;
  onRefreshProgress: (cb: (event: ProviderRefreshProgressEvent) => void) => () => void;
  listModels: () => Promise<ModelInfo[]>;
  addCustomModel: (model: ModelInfo) => Promise<ModelInfo[]>;
  probeModels: () => Promise<ProbeResponse>;
  autoConfigureChains: () => Promise<AppConfig>;
  copyDiagnostics: () => Promise<string>;
  updateChain: (key: ChainKey, entries: ChainEntry[]) => Promise<AppConfig>;
  runCommand: (command: string) => Promise<TaskSummary>;
  stopAgent: () => Promise<void>;
  respondConfirmation: (confirmationId: string, approved: boolean) => Promise<void>;
  listAgents: () => Promise<AgentProfileDescriptor[]>;
  listCapabilities: () => Promise<CapabilityDescriptor[]>;
  toggleCapability: (name: string, enabled: boolean) => Promise<CapabilityDescriptor[]>;
  getQuotaSnapshot: () => Promise<QuotaSnapshotView>;
  getSpendSnapshot: () => Promise<SpendSnapshotView>;
  getLatencyStats: () => Promise<LatencyStatsView>;
  onConfigUpdated: (cb: (cfg: AppConfig) => void) => () => void;
  getMemoryTiers: () => Promise<MemoryTiersSnapshotView>;
  addMemoryFact: (key: string, value: string) => Promise<{ stored: boolean; snapshot: MemoryTiersSnapshotView }>;
  forgetMemoryFact: (needle: string) => Promise<MemoryTiersSnapshotView>;
  forgetAllMemoryTiers: () => Promise<MemoryTiersSnapshotView>;
  exportMemoryTiers: () => Promise<string>;
  createOfficeTable: (req: {
    fileName: string;
    sheetName?: string;
    headers: string[];
    rows: Array<Array<string | number | { value: string | number; formula?: string }>>;
  }) => Promise<OfficeTableResultView>;
  createWriterDraft: (req: {
    purpose: string;
    recipient?: string;
    language: 'en' | 'hi' | 'hinglish';
    tone?: 'polite' | 'formal' | 'casual';
  }) => Promise<WriterDraftResultView>;
  listRoutines: () => Promise<RoutineView[]>;
  saveRoutine: (name: string, triggerPhrase: string, goal: string, commands: string[]) => Promise<RoutineView[]>;
  deleteRoutine: (id: string) => Promise<RoutineView[]>;
  runRoutine: (id: string) => Promise<TaskSummary>;
  getWorkspaces: () => Promise<string[]>;
  setWorkspaces: (folders: string[]) => Promise<string[]>;
  getMemoryState: () => Promise<MemoryStateView>;
  setMemoryEnabled: (enabled: boolean) => Promise<MemoryStateView>;
  searchMemory: (query: string) => Promise<MemorySearchHitView[]>;
  deleteAllMemory: () => Promise<MemoryStateView>;
  getAttemptLogs: () => Promise<AttemptLogEntry[]>;
  getAuditLogs: () => Promise<ActionAuditEntry[]>;
  getRecentTasks: () => Promise<TaskSummary[]>;
  getTaskJournals: () => Promise<TaskJournalView[]>;
  resumeTaskJournal: (id: string) => Promise<TaskSummary>;
  getSikhaoStatus: () => Promise<SikhaoStatusView>;
  startSikhao: () => Promise<SikhaoStatusView>;
  stopSikhao: (goal?: string, triggerPhrase?: string) => Promise<RoutineView | null>;
  runResearch: (req: ResearchRequest) => Promise<ResearchResultView>;
  analyzeGovPage: (url: string, html?: string) => Promise<NavigatorAnalysisView>;
  runCoderTask: (req: CoderRequest) => Promise<CoderResultView>;
  revertCoderCheckpoint: (workspaceDir: string, checkpointRef: string) => Promise<{ ok: boolean; message: string }>;
  getBrowserStatus: () => Promise<BrowserStatusView>;
  getVoiceStatus: () => Promise<WakeStatus>;
  transcribeAudio: (
    audioBase64: string,
    mimeType: string,
  ) => Promise<{ text: string; providerId: string; language?: string; latencyMs?: number }>;
  runDictation: (
    audioBase64: string,
    mimeType: string,
    style: 'raw' | 'professional_english' | 'hindi' | 'short',
  ) => Promise<{ rawTranscript: string; finalText: string; providerId: string }>;
  stopVoice: () => Promise<void>;
  startVoiceCapture: (mode?: 'tap' | 'hold' | 'handsfree') => Promise<void>;
  stopVoiceCapture: () => Promise<void>;
  notifyVoiceProcessing: () => void;
  onVoiceAudioLevel: (cb: (level: number, source: 'mic' | 'tts') => void) => () => void;
  getVoiceDiagnostics: () => Promise<AudioSegmentDiagnostic[]>;
  calibrateMic: () => Promise<{ ok: boolean; noiseFloor: number; advice: string }>;
  speakSample: (req: {
    text: string;
    lang: 'hi' | 'hinglish' | 'en';
    persona?: 'zyp-pro' | 'zyp-warm' | 'zyp-crisp';
    ttsEngine?: 'auto' | 'gemini' | 'os';
  }) => Promise<{ ok: boolean; wavBase64?: string; voiceUsed: VoiceUsedInfo }>;
  submitAudioSegment: (req: {
    audioBase64: string;
    mimeType: string;
    durationMs: number;
    rmsLevel: number;
    noiseFloor: number;
    sessionId?: number;
  }) => Promise<{ ok: boolean; text: string; filteredReason?: string; profileId?: string; result?: string }>;
  transcribePartialAudio: (req: {
    audioBase64: string;
    mimeType: string;
    sessionId: number;
  }) => Promise<{ ok: boolean; text: string }>;
  onVoicePartialText: (
    cb: (payload: { text: string; isFinal: boolean; sessionId?: number }) => void,
  ) => () => void;
  reportAudioPlaybackDone: (requestId: string, rms: number) => void;
  onPlayAudio: (cb: (req: { requestId: string; wavBase64: string; meta: VoiceUsedInfo }) => void) => () => void;
  onCaptureControl: (cb: (action: 'start' | 'stop' | 'cancel' | 'calibrate' | 'chime', mode?: string) => void) => () => void;
  emitAudioLevel: (level: number, source: 'mic' | 'tts') => void;
  recordAudioSegmentDiagnostic: (seg: Omit<AudioSegmentDiagnostic, 'id' | 'timestamp'>) => void;
  onVoiceUsed: (cb: (info: VoiceUsedInfo) => void) => () => void;
  saveVoiceTestClip: (req: { id: string; audioBase64: string; mimeType: string }) => Promise<{ ok: boolean; recordedIds: string[] }>;
  listVoiceTestClips: () => Promise<string[]>;
  startLiveSession: () => Promise<{ ok: boolean; mode: 'live' | 'fallback'; model: string; reason?: string }>;
  stopLiveSession: () => Promise<void>;
  sendLiveAudioChunk: (base64Pcm16k: string) => void;
  sendLiveSpeechEnd: () => void;
  sendLiveText: (text: string) => Promise<{ ok: boolean; mode: 'live' | 'fallback'; message?: string }>;
  onLiveAudioOut: (cb: (base64Pcm24k: string) => void) => () => void;
  onLiveInterrupt: (cb: (reason: string) => void) => () => void;
  onLiveStatus: (cb: (status: { state: string; model: string; detail?: string }) => void) => () => void;
  onLiveTranscript: (
    cb: (payload: { role: 'user' | 'assistant'; text: string; isFinal: boolean }) => void,
  ) => () => void;
  recordTaskFeedback: (req: { taskId: string; command: string; rating: 'up' | 'down'; correction?: string }) => Promise<{ ok: boolean }>;
  getLearningSnapshot: () => Promise<{ sites: Array<{ id: string; name: string; trust: string; requiresLogin: boolean; verifiedPublic: boolean }>; habits: Array<{ id: string; triggerPhrase: string; preferredAction: string; evidenceCount: number; weight: number; status: string }>; feedbackCount: number }>;
  updateHabit: (req: { id: string; triggerPhrase?: string; preferredAction?: string }) => Promise<{ ok: boolean }>;
  deleteHabit: (id: string) => Promise<{ ok: boolean }>;
  resetLearning: () => Promise<{ ok: boolean }>;
  getAwarenessStatus: () => Promise<AwarenessStatusView>;
  setAwarenessEnabled: (enabled: boolean) => Promise<AwarenessStatusView>;
  clearAwarenessSentLog: () => Promise<{ ok: boolean }>;
  cancelWatcher: (id: string) => Promise<{ ok: boolean }>;
  snoozeProactive: () => Promise<{ ok: boolean }>;
  onProactiveRemark: (cb: (remark: ProactiveRemarkView) => void) => () => void;
  toggleFloatingBar: () => Promise<void>;
  showFloatingBar: () => Promise<void>;
  hideFloatingBar: () => Promise<void>;
  openDashboard: () => Promise<void>;
  moveWidgetBy: (dx: number, dy: number) => Promise<void>;
  moveWidgetTo: (x: number, y: number) => Promise<{ x: number; y: number }>;
  snapWidget: () => Promise<{ x: number; y: number }>;
  setWidgetExpanded: (expanded: boolean) => Promise<void>;
  setWidgetDrawer: (open: boolean) => Promise<void>;
  onWidgetExpandedSync: (cb: (expanded: boolean) => void) => () => void;
  showWidgetMenu: () => Promise<void>;
  debugGetWidgetState: () => Promise<WidgetDebugState>;
  debugGetEvents: () => Promise<Array<{ seq: number; name: string; detail?: Record<string, unknown>; timestamp: string }>>;
  debugRecordEvent: (name: string, detail?: Record<string, unknown>) => void;
  onAgentStatus: (cb: (event: AgentStatusEvent) => void) => () => void;
}
