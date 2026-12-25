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
  | 'anthropic'
  | 'deepseek'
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

export type AgentProfileId = 'operator' | 'navigator' | 'researcher' | 'coder' | 'writer' | 'office';

export interface LatencyBreakdown {
  sttMs?: number;
  understandMs?: number;
  planMs?: number;
  toolMs?: number;
  verifyMs?: number;
  totalMs?: number;
}

export interface PerceptionTokensByLevel {
  level0: number;
  level1: number;
  level2: number;
  level3: number;
}

export interface TaskReportSummary {
  done: string[];
  notDone: string[];
  why: string;
  whatITried: string[];
}

export interface TaskSummary {
  id: string;
  command: string;
  status: 'running' | 'completed' | 'failed' | 'aborted' | 'paused_quota';
  summary: string;
  steps: number;
  providerId?: string;
  modelId?: string;
  driverMode: 'Real' | 'Mock';
  executionPath?: 'fast' | 'plan' | 'vision';
  profileId?: AgentProfileId;
  intentName?: string;
  assumptions?: string[];
  tokensByLevel?: PerceptionTokensByLevel;
  report?: TaskReportSummary;
  estimatedCostUsd?: number;
  latencyBreakdown?: LatencyBreakdown;
  continuity?: 'continue' | 'related' | 'new';
  skillReused?: boolean;
  confidence?: number;
  verdict: string;
  startedAt: string;
  endedAt?: string;
}

export interface CapabilityDescriptor {
  name: string;
  description: string;
  riskLevel: RiskLevel;
  examples: string[];
  platforms: Array<'win32' | 'darwin' | 'linux' | 'all'>;
  enabled: boolean;
}

export interface AgentProfileDescriptor {
  id: AgentProfileId;
  name: string;
  systemPrompt: string;
  allowedTools: string[];
  budgets: { steps: number; timeMs: number; tokens: number };
  preferredModelTier: 'cheap' | 'planner' | 'vision';
  perceptionLevels: number[];
}

export interface QuotaBucketView {
  key: string;
  providerId: string;
  modelId: string;
  limits: { rpm: number; tpm: number; rpd: number };
  remainingRequests: number;
  remainingTokens: number;
  requestsToday: number;
  tokensToday: number;
  recent429s: number;
  cooldownMsRemaining: number;
}

export interface QuotaSnapshotView {
  updatedAt: string;
  buckets: QuotaBucketView[];
  pausedTasks: number;
  totalTokensToday: number;
}

export interface RoutineView {
  id: string;
  name: string;
  triggerPhrase: string;
  stepCount: number;
  goal: string;
  createdAt: string;
}

export interface MemoryStateView {
  enabled: boolean;
  entryCount: number;
  retentionDays: number;
  maxBytes: number;
  excludedDomains: string[];
  excludedApps: string[];
}

export interface MemorySearchHitView {
  id: string;
  title: string;
  source: string;
  snippet: string;
  score: number;
  createdAt: string;
}

export interface TaskJournalView {
  id: string;
  goal: string;
  definitionOfDone: string;
  profileId: AgentProfileId;
  status: 'running' | 'paused_quota' | 'completed' | 'failed' | 'aborted';
  currentStep: number;
  completedCheckpoints: string[];
  pauseReason?: string;
  resumeAfterIso?: string;
  report?: TaskReportSummary;
  intendedBuffer?: string;
  updatedAt: string;
}

export interface ResearchRequest {
  topic: string;
  audience?: string;
  language?: string;
  slideCount?: number;
  outputDir?: string;
}

export interface ResearchResultView {
  ok: boolean;
  outputDir: string;
  pptxPath: string;
  notesPath: string;
  sourcesPath: string;
  slidesWritten: number;
  warnings: string[];
  message: string;
}

export interface NavigatorAnalysisView {
  url: string;
  language: 'hi' | 'en' | 'mixed';
  trust: {
    official: boolean;
    level: 'official' | 'warning' | 'danger';
    hostname: string;
    message: string;
  };
  fields: Array<{
    label: string;
    proposedValue: string;
    sensitive: boolean;
    action: 'fill_after_confirm' | 'user_must_enter';
    note?: string;
  }>;
  neverAutoSubmit: true;
}

export interface CoderRequest {
  workspaceDir: string;
  bugDescription: string;
  testCommand?: string;
}

export interface CoderResultView {
  ok: boolean;
  workspaceDir: string;
  checkpointRef?: string;
  iterations: number;
  diff: string;
  message: string;
}

export interface SikhaoStatusView {
  recording: boolean;
  actionCount: number;
}

export interface BrowserStatusView {
  ready: boolean;
  channel: string;
  profileDir: string;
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
  executionPath?: 'fast' | 'plan' | 'vision';
  profileId?: AgentProfileId;
  confirmationId?: string;
  risk?: RiskAssessment;
  /** When true, main process speaks this transient update once (e.g. ~4s slow-wait line). */
  speakOnce?: boolean;
  /** Optional plain-language next step hint for honest failure cards. */
  nextStep?: string;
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

export interface SpendSnapshotView {
  dayKey: string;
  monthKey: string;
  dailyUsd: Record<string, number>;
  monthlyUsd: Record<string, number>;
}

export interface MemoryTiersSnapshotView {
  working: {
    currentTask?: string;
    currentProfile?: AgentProfileId;
    activeApp?: string;
    activeWindow?: string;
    activeFile?: string;
    activeUrl?: string;
  };
  episodic: Array<{
    id: string;
    goal: string;
    summary: string;
    profileId: AgentProfileId;
    result: 'completed' | 'failed' | 'aborted';
    timestamp: string;
    compressed?: boolean;
  }>;
  semantic: Array<{
    key: string;
    value: string;
    source: 'stated' | 'confirmed' | 'learned';
    updatedAt: string;
  }>;
  skills: Array<{
    id: string;
    intent: string;
    successCount: number;
    failureCount: number;
    lastUsedAt: string;
  }>;
  goalStack: Array<{ goal: string; profileId: AgentProfileId; pausedAt: string }>;
}

export interface LatencyStatsView {
  stt: { count: number; p50: number; p95: number };
  understand: { count: number; p50: number; p95: number };
  plan: { count: number; p50: number; p95: number };
  tool: { count: number; p50: number; p95: number };
  verify: { count: number; p50: number; p95: number };
  total: { count: number; p50: number; p95: number };
}

export interface OfficeTableResultView {
  ok: boolean;
  outputPath: string;
  sizeBytes: number;
  headers: string[];
  rowCount: number;
  formulas: string[];
  message: string;
}

export interface WriterDraftResultView {
  subject: string;
  body: string;
  sendBlocked: true;
}

export interface AudioSegmentDiagnostic {
  id: string;
  timestamp: string;
  durationMs: number;
  rmsLevel: number;
  noiseFloor: number;
  speechDetected: boolean;
  sttText: string;
  filteredReason?: string;
  profileId?: AgentProfileId;
  result?: string;
  lowMicWarning?: boolean;
}

export interface VoiceUsedInfo {
  engine: 'gemini-tts' | 'kokoro' | 'windows-sapi' | 'web-speech' | 'cache' | 'none';
  voice: string;
  lang: 'hi' | 'hinglish' | 'en';
  persona: string;
  rms?: number;
  latencyMs?: number;
  savedWavPath?: string;
  fallbackReason?: string;
}

export interface WidgetDebugState {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  visible: boolean;
  focusable: boolean;
  expanded: boolean;
  drawerOpen: boolean;
  workArea: { x: number; y: number; width: number; height: number };
}

export interface WakeStatus {
  activeEngine: WakeMode;
  availableEngines: WakeMode[];
  micAvailable: boolean;
  reason?: string;
}

export interface ScreenEventEntry {
  kind:
    | 'window_change'
    | 'dialog_open'
    | 'dialog_close'
    | 'process_exit'
    | 'download_finished'
    | 'url_change'
    | 'clipboard_change';
  label: string;
  app?: string;
  at: string;
}

export interface SentToProviderEntry {
  id: string;
  reason: string;
  app: string;
  windowTitle: string;
  charsSent: number;
  includedImage: boolean;
  preview: string;
  estimatedTokens: number;
  at: string;
}

export interface WatcherView {
  id: string;
  label: string;
  conditionKind: string;
  target: string;
  status: 'watching' | 'triggered' | 'cancelled' | 'expired';
  nextAction?: string;
  autoActLowRisk: boolean;
  createdAt: string;
  expiresAt: string;
  triggeredAt?: string;
}

export interface ProactiveRemarkView {
  id: string;
  triggerKind: 'watcher' | 'reminder' | 'task_status' | 'error_dialog' | 'build_failed';
  message: string;
  offeredAction?: string;
  createdAt: string;
  snoozedUntil?: string;
}

export interface AwarenessStatusView {
  enabled: boolean;
  pausedByBackoff: boolean;
  backoffReason?: string;
  speakUpLevel: 'off' | 'important' | 'helpful';
  watchClipboard: boolean;
  activeApp: string;
  activeTitle: string;
  isExcluded: boolean;
  excludeReason?: string;
  proactiveTokensToday: number;
  dailyProactiveTokenCap: number;
  modelCallsFromEvents: number;
  recentEvents: ScreenEventEntry[];
  sentToProvider: SentToProviderEntry[];
  watchers: WatcherView[];
  lastRemark: ProactiveRemarkView | null;
  dismissedCounts: Record<string, number>;
}
