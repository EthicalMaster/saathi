import type { AppConfig, ChainEntry, ChainKey } from './schemas';
import type {
  ActionAuditEntry,
  AgentStatusEvent,
  AttemptLogEntry,
  HealthStatus,
  ModelInfo,
  ProbeResponse,
  ProviderId,
  ProviderRefreshProgressEvent,
  RefreshModelsResponse,
  SelfCheckResult,
  TaskSummary,
  WakeStatus,
} from './types';

export const IPC_CHANNELS = {
  APP_PING: 'app:ping',
  APP_SELF_CHECK: 'app:selfCheck',
  CONFIG_GET: 'config:get',
  CONFIG_UPDATE: 'config:update',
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
  LOGS_GET: 'logs:get',
  AUDIT_GET: 'audit:get',
  TASKS_GET: 'tasks:get',
  VOICE_STATUS: 'voice:status',
  VOICE_TRANSCRIBE: 'voice:transcribe',
  FLOATING_TOGGLE: 'floating:toggle',
  FLOATING_HIDE: 'floating:hide',
  DASHBOARD_OPEN: 'dashboard:open',
} as const;

export interface SecretStatusMap {
  groq: { configured: boolean; masked: string };
  gemini: { configured: boolean; masked: string };
  openrouter: { configured: boolean; masked: string };
  'openai-compat': { configured: boolean; masked: string };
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
  getAttemptLogs: () => Promise<AttemptLogEntry[]>;
  getAuditLogs: () => Promise<ActionAuditEntry[]>;
  getRecentTasks: () => Promise<TaskSummary[]>;
  getVoiceStatus: () => Promise<WakeStatus>;
  transcribeAudio: (
    audioBase64: string,
    mimeType: string,
  ) => Promise<{ text: string; providerId: string; language?: string; latencyMs?: number }>;
  toggleFloatingBar: () => Promise<void>;
  hideFloatingBar: () => Promise<void>;
  openDashboard: () => Promise<void>;
  onAgentStatus: (cb: (event: AgentStatusEvent) => void) => () => void;
}
