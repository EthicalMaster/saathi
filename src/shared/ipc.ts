import type { AppConfig, ChainEntry, ChainKey } from './schemas';
import type {
  ActionAuditEntry,
  AgentProfileDescriptor,
  AgentStatusEvent,
  AttemptLogEntry,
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
  FLOATING_TOGGLE: 'floating:toggle',
  FLOATING_HIDE: 'floating:hide',
  DASHBOARD_OPEN: 'dashboard:open',
  WIDGET_MOVE_BY: 'widget:moveBy',
  WIDGET_SNAP: 'widget:snap',
  WIDGET_SET_EXPANDED: 'widget:setExpanded',
  WIDGET_EXPANDED_SYNC: 'widget:expandedSync',
  WIDGET_SHOW_MENU: 'widget:showMenu',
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

export interface SaathiApi {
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
  toggleFloatingBar: () => Promise<void>;
  hideFloatingBar: () => Promise<void>;
  openDashboard: () => Promise<void>;
  moveWidgetBy: (dx: number, dy: number) => Promise<void>;
  snapWidget: () => Promise<{ x: number; y: number }>;
  setWidgetExpanded: (expanded: boolean) => Promise<void>;
  onWidgetExpandedSync: (cb: (expanded: boolean) => void) => () => void;
  showWidgetMenu: () => Promise<void>;
  onAgentStatus: (cb: (event: AgentStatusEvent) => void) => () => void;
}
