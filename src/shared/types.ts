export type Capability =
  | 'text'
  | 'vision'
  | 'tools'
  | 'json'
  | 'stt'
  | 'tts'
  | 'embedding'
  | 'realtime'
  | 'untagged';

export type ProviderId =
  | 'groq'
  | 'gemini'
  | 'openai-compat'
  | 'openrouter'
  | 'ollama'
  | 'mock';

export type ModelSource = 'discovered' | 'user' | 'seed';

export interface ModelInfo {
  id: string;
  providerId: ProviderId;
  name: string;
  capabilities: Capability[];
  contextWindow?: number;
  latencyTier?: 'fast' | 'medium' | 'slow';
  priceTier?: 'free' | 'low' | 'medium' | 'high';
  source: ModelSource;
  deprecated?: boolean;
}

export interface ProviderRefreshResult {
  providerId: ProviderId;
  ok: boolean;
  foundCount: number;
  shownCount: number;
  pagesFetched: number;
  latencyMs: number;
  cacheBypassed: boolean;
  error?: string;
}

export interface ProviderRefreshProgressEvent {
  providerId: ProviderId;
  status: 'pending' | 'loading' | 'done' | 'error';
  result?: ProviderRefreshResult;
}

export interface RefreshModelsResponse {
  models: ModelInfo[];
  results: ProviderRefreshResult[];
}

export interface HealthStatus {
  ok: boolean;
  providerId: ProviderId;
  latencyMs?: number;
  message?: string;
  needsAuth?: boolean;
  checkedAt: string;
}

export type SafetyMode = 'hands-free' | 'ask-for-risky' | 'ask-always';

export type RiskActionClass =
  | 'delete_files'
  | 'send_message'
  | 'payment'
  | 'password_entry'
  | 'close_unsaved'
  | 'force_close'
  | 'shell_command'
  | 'system_setting';

export type RiskLevel = 'low' | 'medium' | 'high' | 'blocked';

export interface RiskAssessment {
  level: RiskLevel;
  reason: string;
  actionClass?: RiskActionClass;
  requiresConfirmation: boolean;
  blocked: boolean;
}

export type AgentLanguage = 'auto' | 'en' | 'hi' | 'hinglish';

export type AgentPhase =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'observing'
  | 'thinking'
  | 'acting'
  | 'verifying'
  | 'awaiting_confirmation'
  | 'speaking'
  | 'done'
  | 'error'
  | 'aborted';

export interface AttemptLogEntry {
  id: string;
  timestamp: string;
  capability: string;
  providerId: string;
  modelId: string;
  latencyMs: number;
  outcome: 'success' | 'error' | 'timeout' | 'rate_limited' | 'auth_failed' | 'deprecated' | 'circuit_open' | 'repaired';
  statusCode?: number;
  promptTokens?: number;
  completionTokens?: number;
  errorMessage?: string;
}

export interface TaskSummary {
  id: string;
  command: string;
  status: 'running' | 'completed' | 'failed' | 'aborted';
  summary: string;
  steps: number;
  providerId?: string;
  modelId?: string;
  driverMode: 'Real' | 'Mock';
  executionPath?: 'fast' | 'vision';
  intentName?: string;
  verdict: string;
  startedAt: string;
  endedAt?: string;
}

export interface AgentStepLogEntry {
  step: number;
  tool: string;
  resultOk: boolean;
  summary: string;
  providerId?: string;
  modelId?: string;
  timestamp: string;
}

export interface ProbeResult {
  providerId: ProviderId;
  modelId: string;
  capability: 'vision+tools' | 'vision' | 'tools' | 'stt';
  ok: boolean;
  latencyMs: number;
  error?: string;
  rateLimited?: boolean;
  probedAt: string;
}

export interface SelfCheckStep {
  name: string;
  ok: boolean;
  detail: string;
}

export interface SelfCheckResult {
  ok: boolean;
  driverMode: 'Real' | 'Mock';
  providerId?: string;
  modelId?: string;
  steps: SelfCheckStep[];
}

export interface ProbeResponse {
  results: ProbeResult[];
  probeCallsUsed: number;
  maxProbeCalls: number;
  rateLimitedProviders: ProviderId[];
}

export interface AgentStatusEvent {
  phase: AgentPhase;
  message: string;
  taskId?: string;
  step?: number;
  maxSteps?: number;
  detail?: string;
  providerId?: string;
  modelId?: string;
  driverMode?: 'Real' | 'Mock';
  executionPath?: 'fast' | 'vision';
  confirmationId?: string;
  risk?: RiskAssessment;
}

export interface ActionAuditEntry {
  id: string;
  timestamp: string;
  taskId: string;
  tool: string;
  summary: string;
  riskLevel: RiskLevel;
  approved: boolean;
  resultOk: boolean;
}

export interface WindowInfo {
  id: string;
  title: string;
  processName: string;
  isActive: boolean;
  state?: 'normal' | 'minimized' | 'maximized';
  hwnd?: string;
  bounds?: { x: number; y: number; width: number; height: number };
}

export interface RunningAppInfo {
  processName: string;
  windowCount: number;
  titles: string[];
}

export type WakeMode = 'vosk' | 'ptt' | 'typed';

export interface WakeStatus {
  activeEngine: WakeMode;
  availableEngines: WakeMode[];
  micAvailable: boolean;
  reason?: string;
}
