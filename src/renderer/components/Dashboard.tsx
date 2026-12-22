import { useEffect, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { Toaster, toast as sonnerToast } from 'sonner';
import {
  Activity,
  Bot,
  Code2,
  Compass,
  FolderOpen,
  Gauge,
  Globe,
  Home,
  Link2,
  ListTodo,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Repeat,
  ScrollText,
  Search,
  Settings,
  Shield,
  Square,
  Wrench,
  Brain,
} from 'lucide-react';
import { BRAND } from '@shared/brand';
import type { SaathiApi, SecretStatusMap } from '@shared/ipc';
import type { AppConfig, ChainEntry, ChainKey } from '@shared/schemas';
import type {
  ActionAuditEntry,
  AgentStatusEvent,
  AttemptLogEntry,
  Capability,
  HealthStatus,
  ModelInfo,
  ProbeResponse,
  ProviderId,
  ProviderRefreshProgressEvent,
  RiskActionClass,
  SelfCheckResult,
  TaskSummary,
  WakeStatus,
} from '@shared/types';
import {
  AgentsPanel,
  CapabilitiesPanel,
  CoderPanel,
  MemoryPanel,
  NavigatorPanel,
  QuotaPanel,
  ResearchPanel,
  RoutinesPanel,
  TasksPanel,
  WorkspacesPanel,
} from './Phase3Panels';
import { AnimatedSwitch, CommandPalette, StatusOrb, TaskTimeline } from './UiPrimitives';

export type DashboardTab =
  | 'home'
  | 'tasks'
  | 'agents'
  | 'capabilities'
  | 'quota'
  | 'routines'
  | 'workspaces'
  | 'memory'
  | 'research'
  | 'navigator'
  | 'coder'
  | 'connections'
  | 'chains'
  | 'voice'
  | 'safety'
  | 'logs'
  | 'settings';

const TABS: Array<{ id: DashboardTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'tasks', label: 'Tasks', icon: ListTodo },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'capabilities', label: 'Capabilities', icon: Wrench },
  { id: 'quota', label: 'Quota', icon: Gauge },
  { id: 'routines', label: 'Routines', icon: Repeat },
  { id: 'workspaces', label: 'Workspaces', icon: FolderOpen },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'navigator', label: 'Navigator', icon: Compass },
  { id: 'coder', label: 'Coder', icon: Code2 },
  { id: 'connections', label: 'Connections', icon: Link2 },
  { id: 'chains', label: 'Fallback Chains', icon: Activity },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'safety', label: 'Safety', icon: Shield },
  { id: 'logs', label: 'Logs', icon: ScrollText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const PROVIDERS: Array<{ id: ProviderId; label: string; description: string; needsKey: boolean }> = [
  { id: 'groq', label: 'Groq', description: 'Ultra-fast Whisper STT & Llama vision/tools', needsKey: true },
  { id: 'gemini', label: 'Gemini', description: 'Google AI Studio multimodal Flash models', needsKey: true },
  { id: 'openrouter', label: 'OpenRouter', description: 'Unified gateway with free & frontier models', needsKey: true },
  { id: 'openai-compat', label: 'OpenAI-Compatible', description: 'OpenAI, Together, DeepSeek, Mistral, LM Studio, vLLM', needsKey: true },
  { id: 'ollama', label: 'Ollama (Local)', description: 'Offline local models at localhost:11434', needsKey: false },
  { id: 'mock', label: 'Mock (Built-in)', description: 'Zero-key deterministic demo/test provider', needsKey: false },
];

const RISK_CLASSES: Array<{ id: RiskActionClass; label: string }> = [
  { id: 'delete_files', label: 'Deleting files' },
  { id: 'send_message', label: 'Sending messages / emails' },
  { id: 'payment', label: 'Payments & purchases' },
  { id: 'close_unsaved', label: 'Closing windows (Alt+F4)' },
  { id: 'shell_command', label: 'Shell / terminal commands' },
  { id: 'system_setting', label: 'System settings changes' },
];

const CHAIN_KEYS: ChainKey[] = ['vision+tools', 'vision', 'text+tools', 'text', 'stt', 'tts'];

interface DashboardProps {
  api: SaathiApi;
  status: AgentStatusEvent;
  onStatusChange: (evt: AgentStatusEvent) => void;
}

export function Dashboard({ api, status, onStatusChange }: DashboardProps): JSX.Element {
  const [tab, setTab] = useState<DashboardTab>('home');
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [secrets, setSecrets] = useState<SecretStatusMap | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [attempts, setAttempts] = useState<AttemptLogEntry[]>([]);
  const [audit, setAudit] = useState<ActionAuditEntry[]>([]);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus | null>(null);
  const [health, setHealth] = useState<Partial<Record<ProviderId, HealthStatus>>>({});
  const [keyDrafts, setKeyDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [modelSearch, setModelSearch] = useState('');
  const [capFilter, setCapFilter] = useState<Capability | 'all'>('all');
  const [showAll, setShowAll] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState<
    Partial<Record<ProviderId, ProviderRefreshProgressEvent>>
  >({});
  const [customModelId, setCustomModelId] = useState('');
  const [customModelProvider, setCustomModelProvider] = useState<ProviderId>('openai-compat');
  const [commandInput, setCommandInput] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeResponse, setProbeResponse] = useState<ProbeResponse | null>(null);
  const [micTesting, setMicTesting] = useState(false);
  const [micResult, setMicResult] = useState<string>('');
  const [selfCheck, setSelfCheck] = useState<SelfCheckResult | null>(null);
  const [selfChecking, setSelfChecking] = useState(false);
  const [toast, setToast] = useState<string>('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [taskAnimRef] = useAutoAnimate<HTMLDivElement>();

  const notify = (msg: string) => {
    setToast(msg);
    sonnerToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  useEffect(() => {
    void (async () => {
      const [cfg, sec, mdl, log, aud, tsk, wk] = await Promise.all([
        api.getConfig(),
        api.getSecretStatus(),
        api.listModels(),
        api.getAttemptLogs(),
        api.getAuditLogs(),
        api.getRecentTasks(),
        api.getVoiceStatus(),
      ]);
      setConfig(cfg);
      setSecrets(sec);
      setModels(mdl);
      setAttempts(log);
      setAudit(aud);
      setTasks(tsk);
      setWakeStatus(wk);
    })();
    return api.onRefreshProgress((evt) => {
      setRefreshProgress((prev) => ({ ...prev, [evt.providerId]: evt }));
    });
  }, [api]);

  const refreshLogs = async () => {
    const [log, aud, tsk] = await Promise.all([
      api.getAttemptLogs(),
      api.getAuditLogs(),
      api.getRecentTasks(),
    ]);
    setAttempts(log);
    setAudit(aud);
    setTasks(tsk);
  };

  const handleRunCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd) return;
    onStatusChange({ phase: 'thinking', message: `Running: ${cmd}` });
    await api.runCommand(cmd);
    setCommandInput('');
    await refreshLogs();
  };

  const handleSaveKey = async (providerId: ProviderId) => {
    const draft = keyDrafts[providerId]?.trim() ?? '';
    if (!draft) return;
    const updated = await api.setSecret(providerId, draft);
    setSecrets(updated);
    setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
    notify(`Saved ${providerId} key securely.`);
  };

  const handleTestProvider = async (providerId: ProviderId) => {
    const res = await api.checkProviderHealth(providerId);
    setHealth((prev) => ({ ...prev, [providerId]: res }));
    notify(`${providerId}: ${res.ok ? 'Connected' : res.message ?? 'Failed'}`);
  };

  const handleRefreshModels = async (providerId?: ProviderId) => {
    setRefreshing(true);
    try {
      const response = await api.refreshModels(providerId);
      setModels(response.models);
      setRefreshProgress((prev) => {
        const next = { ...prev };
        for (const r of response.results) {
          next[r.providerId] = {
            providerId: r.providerId,
            status: r.ok ? 'done' : 'error',
            result: r,
          };
        }
        return next;
      });
      await refreshLogs();
      const failed = response.results.filter((r) => !r.ok).length;
      const totalFound = response.results.reduce((sum, r) => sum + r.foundCount, 0);
      notify(
        failed > 0
          ? `Refreshed: ${totalFound} found, ${response.models.length} shown (${failed} provider failed).`
          : `Models refreshed: ${totalFound} found, ${response.models.length} shown.`,
      );
    } catch (err) {
      notify(`Refresh failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSetDriverMode = async (useMock: boolean) => {
    if (!config) return;
    if (!useMock && !config.realDesktopConfirmed) {
      const confirmed = window.confirm(
        'Enable REAL desktop control? Saathi will be able to open apps, click, and type on your real Windows screen. Safety mode defaults to Ask-for-risky, and Esc aborts immediately.',
      );
      if (!confirmed) return;
      const updated = await api.updateConfig({
        useMockDesktop: false,
        realDesktopConfirmed: true,
      });
      setConfig(updated);
      notify('Real desktop control enabled.');
      return;
    }
    const updated = await api.updateConfig({ useMockDesktop: useMock });
    setConfig(updated);
    notify(useMock ? 'Switched to Mock Desktop.' : 'Switched to Real Desktop.');
  };

  const handleProbeModels = async () => {
    setProbing(true);
    try {
      const res = await api.probeModels();
      setProbeResponse(res);
      await refreshLogs();
      notify(
        `Probe finished: ${res.probeCallsUsed}/${res.maxProbeCalls} calls` +
          (res.rateLimitedProviders.length > 0
            ? ` (rate-limited: ${res.rateLimitedProviders.join(', ')})`
            : ''),
      );
    } catch (err) {
      notify(`Probe failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setProbing(false);
    }
  };

  const handleAutoConfigureChains = async () => {
    const updated = await api.autoConfigureChains();
    setConfig(updated);
    notify('Fallback chains auto-configured from working probed models.');
  };

  const handleRunSelfCheck = async () => {
    setSelfChecking(true);
    try {
      const res = await api.runSelfCheck();
      setSelfCheck(res);
      notify(res.ok ? 'Self-check PASSED.' : 'Self-check finished with warnings/failures.');
    } finally {
      setSelfChecking(false);
    }
  };

  const handleCopyDiagnostics = async () => {
    await api.copyDiagnostics();
    notify('Redacted diagnostics copied to clipboard.');
  };

  const handleTestMicrophone = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicResult('Microphone capture unavailable in this environment.');
      return;
    }
    setMicTesting(true);
    setMicResult('Recording for 3 seconds...');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
      });
      recorder.start();
      await new Promise((r) => setTimeout(r, 3000));
      recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
      const blob = await done;
      const buf = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < buf.length; i++) binary += String.fromCharCode(buf[i] ?? 0);
      const base64 = btoa(binary);
      const res = await api.transcribeAudio(base64, blob.type || 'audio/webm');
      setMicResult(
        `Transcript: "${res.text || '(empty)'}" · provider=${res.providerId} · lang=${res.language ?? 'auto'} · latency=${res.latencyMs ?? 0}ms`,
      );
    } catch (err) {
      setMicResult(`Mic test error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMicTesting(false);
    }
  };

  const handleAddCustomModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customModelId.trim()) return;
    const updated = await api.addCustomModel({
      id: customModelId.trim(),
      providerId: customModelProvider,
      name: customModelId.trim(),
      capabilities: ['text', 'vision', 'tools'],
      source: 'user',
    });
    setModels(updated);
    setCustomModelId('');
    notify(`Added custom model ${customModelId.trim()}.`);
  };

  const moveChainEntry = async (key: ChainKey, idx: number, dir: -1 | 1) => {
    if (!config) return;
    const list = [...(config.chains[key] ?? [])];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const [item] = list.splice(idx, 1);
    if (!item) return;
    list.splice(target, 0, item);
    const updated = await api.updateChain(key, list as ChainEntry[]);
    setConfig(updated);
  };

  const untaggedCount = models.filter((m) => m.capabilities.includes('untagged')).length;

  const filteredModels = models.filter((m) => {
    const isUntagged = m.capabilities.includes('untagged');
    if (!showAll && isUntagged && capFilter !== 'untagged') return false;
    const matchesSearch =
      !modelSearch.trim() ||
      m.id.toLowerCase().includes(modelSearch.toLowerCase()) ||
      m.providerId.toLowerCase().includes(modelSearch.toLowerCase()) ||
      m.name.toLowerCase().includes(modelSearch.toLowerCase());
    const matchesCap = capFilter === 'all' || m.capabilities.includes(capFilter);
    return matchesSearch && matchesCap;
  });

  const prefersLight =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches;
  const resolvedTheme =
    config?.theme === 'auto' ? (prefersLight ? 'light' : 'dark') : (config?.theme ?? 'dark');
  const reduceMotion = Boolean(config?.reduceMotion);

  const paletteItems = [
    ...TABS.map((t) => ({
      id: `tab-${t.id}`,
      label: t.label,
      group: 'Navigate',
      onSelect: () => setTab(t.id),
    })),
    {
      id: 'act-stop',
      label: 'Stop Voice, TTS & Active Task',
      group: 'Action',
      onSelect: () => {
        void api.stopVoice();
        notify('Stopped everything.');
      },
    },
    {
      id: 'act-self-check',
      label: 'Run self-check (Notepad)',
      group: 'Action',
      onSelect: () => void handleRunSelfCheck(),
    },
    {
      id: 'act-widget',
      label: 'Toggle Floating Orb Widget',
      group: 'Action',
      onSelect: () => void api.toggleFloatingBar(),
    },
  ];

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <Toaster position="bottom-right" theme={resolvedTheme} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />
      <div
        className={`dashboard theme-${resolvedTheme} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}
        data-reduce-motion={reduceMotion ? 'true' : 'false'}
      >
        <aside className="sidebar" aria-label="Primary navigation">
          <div className="sidebar-brand">
            <div className="brand-group">
              <span className="brand-dot" aria-hidden="true" />
              {!sidebarCollapsed && <h1>{BRAND.name}</h1>}
            </div>
            <button
              type="button"
              className="btn-ghost"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setSidebarCollapsed((c) => !c)}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>
          <nav className="nav-list">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`nav-item ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  title={t.label}
                  onClick={() => setTab(t.id)}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-active"
                      className="nav-active-pill"
                      transition={{ duration: 0.16 }}
                    />
                  )}
                  <Icon size={16} aria-hidden="true" />
                  {!sidebarCollapsed && <span>{t.label}</span>}
                </button>
              );
            })}
          </nav>
          <div className="sidebar-footer">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setPaletteOpen(true)}
              title="Command Palette (Ctrl+K)"
            >
              <Search size={15} />
              {!sidebarCollapsed && <span>Commands (Ctrl+K)</span>}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void api.toggleFloatingBar()}
            >
              {sidebarCollapsed ? 'Orb' : 'Floating Orb (Ctrl+Space)'}
            </button>
          </div>
        </aside>

        <main className="main-content">
          <header className="top-bar">
            <div className="mission-strip">
              <StatusOrb phase={status.phase} />
              <div>
                <h2>{TABS.find((t) => t.id === tab)?.label}</h2>
                <span className={`status-pill status-${status.phase}`} aria-live="polite">
                  {status.phase}: {status.message}
                </span>
              </div>
            </div>
            <div className="top-bar-actions">
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  void api.stopVoice();
                  notify('Stopped voice, TTS, and active task.');
                }}
              >
                <Square size={14} /> Stop (Esc)
              </button>
            </div>
          </header>

        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}

        {status.phase === 'awaiting_confirmation' && status.confirmationId && (
          <div className="card confirm-banner" role="alert">
            <strong>Safety Confirmation Required:</strong> {status.message}
            <div className="confirm-row">
              <button
                type="button"
                className="btn-primary"
                onClick={() => void api.respondConfirmation(status.confirmationId!, true)}
              >
                Approve
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => void api.respondConfirmation(status.confirmationId!, false)}
              >
                Deny
              </button>
            </div>
          </div>
        )}

        {tab === 'home' && (
          <motion.section
            className="page-grid"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            {config && !config.onboardingCompleted && (
              <div className="card card-subtle">
                <div className="row-between">
                  <div>
                    <strong>Quick Setup Checklist</strong>
                    <div className="muted small">
                      1. Add API keys (Connections) · 2. Refresh &amp; Probe · 3. Confirm Real driver · 4. Test Mic &amp; Voice Mode · 5. Approve Workspaces · 6. Try &ldquo;open notepad&rdquo;
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() =>
                      void api.updateConfig({ onboardingCompleted: true }).then(setConfig)
                    }
                  >
                    Mark Ready
                  </button>
                </div>
              </div>
            )}

            <div className="card">
              <h3>Quick Command</h3>
              <form className="inline-form" onSubmit={(e) => void handleRunCommand(e)}>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder='Try: "idle mein tic tac toe banao" or "youtube pe lofi chalao"'
                  aria-label="Run a command"
                />
                <button type="submit" className="btn-primary">
                  Run
                </button>
              </form>
              <div className="row-actions">
                <span>Desktop driver:</span>
                <div className="segmented" role="group" aria-label="Desktop driver mode">
                  <button
                    type="button"
                    className={config?.useMockDesktop ? 'active' : ''}
                    onClick={() => void handleSetDriverMode(true)}
                  >
                    Mock
                  </button>
                  <button
                    type="button"
                    className={!config?.useMockDesktop ? 'active' : ''}
                    onClick={() => void handleSetDriverMode(false)}
                  >
                    Real
                  </button>
                </div>
                <span className="muted">
                  · Wake: <strong>{wakeStatus?.activeEngine ?? 'typed'}</strong>
                </span>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={selfChecking}
                  onClick={() => void handleRunSelfCheck()}
                >
                  {selfChecking ? 'Checking…' : 'Run self-check'}
                </button>
              </div>
              {selfCheck && (
                <div className="refresh-status-list" role="status">
                  <div className={`refresh-status-row ${selfCheck.ok ? 'refresh-done' : 'refresh-error'}`}>
                    <strong>
                      Self-check ({selfCheck.driverMode}) · {selfCheck.providerId ?? 'none'} /{' '}
                      {selfCheck.modelId ?? 'none'}
                    </strong>
                    <span>{selfCheck.ok ? 'PASS' : 'CHECK'}</span>
                  </div>
                  {selfCheck.steps.map((s) => (
                    <div key={s.name} className={`refresh-status-row ${s.ok ? 'refresh-done' : 'refresh-error'}`}>
                      <span>{s.name}</span>
                      <span>
                        [{s.ok ? 'PASS' : 'FAIL'}] {s.detail}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card" ref={taskAnimRef}>
              <h3>Recent Tasks</h3>
              <TaskTimeline tasks={tasks} />
            </div>
          </motion.section>
        )}

        {tab === 'connections' && (
          <section className="page-stack">
            <div className="provider-grid">
              {PROVIDERS.map((p) => {
                const sec = secrets?.[p.id];
                const h = health[p.id];
                return (
                  <div key={p.id} className="card">
                    <div className="card-header">
                      <div>
                        <h3>{p.label}</h3>
                        <p className="muted">{p.description}</p>
                      </div>
                      <span className={`badge ${sec?.configured ? 'badge-completed' : 'badge-failed'}`}>
                        {sec?.configured ? `Configured (${sec.masked})` : 'No key'}
                      </span>
                    </div>
                    {p.needsKey && (
                      <div className="inline-form">
                        <input
                          type="password"
                          placeholder={`Enter ${p.label} API key`}
                          aria-label={`${p.label} API key`}
                          value={keyDrafts[p.id] ?? ''}
                          onChange={(e) =>
                            setKeyDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => void handleSaveKey(p.id)}
                        >
                          Save
                        </button>
                      </div>
                    )}
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => void handleTestProvider(p.id)}
                      >
                        Test
                      </button>
                      {p.needsKey && sec?.configured && (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => {
                            void api.clearSecret(p.id).then(setSecrets);
                          }}
                        >
                          Clear Key
                        </button>
                      )}
                      {h && (
                        <span className="muted">
                          {h.ok ? `OK (${h.latencyMs ?? 0}ms)` : h.message}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3>
                    Models ({filteredModels.length} shown / {models.length} total)
                  </h3>
                  {untaggedCount > 0 && (
                    <p className="muted">
                      {untaggedCount} untagged model{untaggedCount === 1 ? '' : 's'}{' '}
                      {showAll ? 'shown' : 'hidden — enable "Show all" to view'}.
                    </p>
                  )}
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={refreshing}
                    onClick={() => void handleRefreshModels()}
                  >
                    {refreshing ? 'Refreshing…' : 'Refresh Models'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={probing}
                    onClick={() => void handleProbeModels()}
                  >
                    {probing ? 'Probing…' : 'Probe Top Models'}
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!probeResponse || probeResponse.results.filter((r) => r.ok).length === 0}
                    onClick={() => void handleAutoConfigureChains()}
                  >
                    Auto-configure chains
                  </button>
                </div>
              </div>

              {probeResponse && (
                <div className="refresh-status-row refresh-done" role="status">
                  <span>
                    Probed {probeResponse.probeCallsUsed}/{probeResponse.maxProbeCalls} calls ·{' '}
                    {probeResponse.results.filter((r) => r.ok).length} working
                    {probeResponse.rateLimitedProviders.length > 0
                      ? ` · 429 skipped: ${probeResponse.rateLimitedProviders.join(', ')}`
                      : ''}
                  </span>
                </div>
              )}

              {Object.keys(refreshProgress).length > 0 && (
                <ul className="refresh-status-list" aria-label="Per-provider refresh status">
                  {PROVIDERS.map((p) => {
                    const entry = refreshProgress[p.id];
                    if (!entry) return null;
                    const r = entry.result;
                    return (
                      <li
                        key={p.id}
                        className={`refresh-status-row refresh-${entry.status}`}
                      >
                        <strong>{p.label}</strong>
                        {entry.status === 'loading' && <span>Loading…</span>}
                        {entry.status === 'pending' && <span>Queued…</span>}
                        {entry.status === 'done' && r && (
                          <span>
                            Found {r.foundCount}, shown {r.shownCount}
                            {r.pagesFetched > 0 ? ` (${r.pagesFetched}p)` : ''} · {r.latencyMs}ms
                            {r.cacheBypassed ? ' · live' : ' · cached'}
                          </span>
                        )}
                        {entry.status === 'error' && r && (
                          <span className="refresh-error-text">
                            Error (shown {r.shownCount}): {r.error}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="inline-form">
                <input
                  type="search"
                  placeholder="Search models..."
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  aria-label="Search models"
                />
                <select
                  value={capFilter}
                  onChange={(e) => setCapFilter(e.target.value as Capability | 'all')}
                  aria-label="Filter by capability"
                >
                  <option value="all">All capabilities</option>
                  <option value="vision">vision</option>
                  <option value="tools">tools</option>
                  <option value="text">text</option>
                  <option value="json">json</option>
                  <option value="stt">stt</option>
                  <option value="tts">tts</option>
                  <option value="embedding">embedding</option>
                  <option value="realtime">realtime</option>
                  <option value="untagged">untagged</option>
                </select>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={showAll}
                    onChange={(e) => setShowAll(e.target.checked)}
                  />
                  Show all
                </label>
              </div>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Model ID</th>
                    <th>Capabilities</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredModels.map((m) => (
                    <tr key={`${m.providerId}:${m.id}`}>
                      <td>{m.providerId}</td>
                      <td>
                        <code>{m.id}</code>
                      </td>
                      <td>
                        {m.capabilities.map((cap) => (
                          <span
                            key={cap}
                            className={`cap-badge ${cap === 'untagged' ? 'cap-untagged' : ''}`}
                          >
                            {cap}
                          </span>
                        ))}
                      </td>
                      <td>{m.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <form className="inline-form" onSubmit={(e) => void handleAddCustomModel(e)}>
                <select
                  value={customModelProvider}
                  onChange={(e) => setCustomModelProvider(e.target.value as ProviderId)}
                  aria-label="Custom model provider"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Custom model ID..."
                  value={customModelId}
                  onChange={(e) => setCustomModelId(e.target.value)}
                  aria-label="Custom model ID"
                />
                <button type="submit" className="btn-secondary">
                  Add Custom Model
                </button>
              </form>
            </div>
          </section>
        )}

        {tab === 'chains' && config && (
          <section className="page-stack">
            {CHAIN_KEYS.map((key) => (
              <div key={key} className="card">
                <h3>Chain: {key}</h3>
                <ol className="chain-list">
                  {(config.chains[key] ?? []).map((entry, idx) => (
                    <li key={`${entry.providerId}:${entry.modelId}:${idx}`} className="chain-item">
                      <span>
                        <strong>{entry.providerId}</strong> / <code>{entry.modelId}</code>
                      </span>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={idx === 0}
                          onClick={() => void moveChainEntry(key, idx, -1)}
                          aria-label={`Move ${entry.modelId} up`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={idx === (config.chains[key]?.length ?? 0) - 1}
                          onClick={() => void moveChainEntry(key, idx, 1)}
                          aria-label={`Move ${entry.modelId} down`}
                        >
                          ↓
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </section>
        )}

        {tab === 'voice' && config && (
          <section className="card page-stack">
            <h3>Voice &amp; Hands-Free Modes</h3>
            <p className="muted">
              Active wake engine: <strong>{wakeStatus?.activeEngine ?? 'typed'}</strong>
              {wakeStatus?.reason ? ` — ${wakeStatus.reason}` : ''}
            </p>
            <label className="field-row">
              <span>Voice mode</span>
              <select
                value={config.voice.mode}
                onChange={(e) => {
                  void api
                    .updateConfig({
                      voice: { ...config.voice, mode: e.target.value as AppConfig['voice']['mode'] },
                    })
                    .then(setConfig);
                }}
              >
                <option value="ptt">Push-to-talk ({config.hotkeys.pushToTalk})</option>
                <option value="wake">Wake word (&ldquo;Hey Saathi&rdquo;)</option>
                <option value="auto">Auto (continuous conversation w/ echo gate)</option>
              </select>
            </label>
            <label className="field-row">
              <span>Mute microphone</span>
              <input
                type="checkbox"
                checked={config.voice.muted}
                onChange={(e) => {
                  void api
                    .updateConfig({ voice: { ...config.voice, muted: e.target.checked } })
                    .then(setConfig);
                }}
              />
            </label>
            <label className="field-row">
              <span>Preferred language</span>
              <select
                value={config.voice.preferredLanguage}
                onChange={(e) => {
                  void api
                    .updateConfig({
                      voice: {
                        ...config.voice,
                        preferredLanguage: e.target.value as AppConfig['voice']['preferredLanguage'],
                      },
                    })
                    .then(setConfig);
                }}
              >
                <option value="auto">Auto (Hindi / English / Hinglish)</option>
                <option value="hinglish">Hinglish (Roman)</option>
                <option value="hi">Hindi (Devanagari)</option>
                <option value="en">English</option>
              </select>
            </label>
            <label className="field-row">
              <span>Spoken replies (TTS, max 2 sentences)</span>
              <input
                type="checkbox"
                checked={config.voice.ttsEnabled}
                onChange={(e) => {
                  void api
                    .updateConfig({ voice: { ...config.voice, ttsEnabled: e.target.checked } })
                    .then(setConfig);
                }}
              />
            </label>
            <label className="field-row">
              <span>Speech speed ({config.voice.ttsRate.toFixed(1)}x)</span>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.1}
                value={config.voice.ttsRate}
                onChange={(e) => {
                  void api
                    .updateConfig({ voice: { ...config.voice, ttsRate: Number(e.target.value) } })
                    .then(setConfig);
                }}
              />
            </label>
            <div className="row-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={micTesting}
                onClick={() => void handleTestMicrophone()}
              >
                {micTesting ? 'Recording 3s…' : 'Test microphone (3s)'}
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  void api.stopVoice();
                  notify('Voice, TTS, and active task stopped.');
                }}
              >
                Stop Voice &amp; Task
              </button>
              {micResult && <span className="muted">{micResult}</span>}
            </div>
            <p className="muted small">
              High-priority stop words: &ldquo;ruko&rdquo;, &ldquo;stop&rdquo;, &ldquo;chup&rdquo;, &ldquo;band karo&rdquo;, &ldquo;cancel&rdquo; (Esc aborts globally in &lt;500 ms).
            </p>
            <p className="muted">
              Wake phrases: {config.voice.wakePhrases.join(', ')}. For offline wake spotting, download{' '}
              <code>vosk-model-small-en-in-0.4</code> or <code>vosk-model-small-hi-0.22</code> from{' '}
              https://alphacephei.com/vosk/models into <code>%APPDATA%\saathi\models\vosk</code>.
            </p>
          </section>
        )}

        {tab === 'safety' && config && (
          <section className="card page-stack">
            <h3>Safety Rails</h3>
            <label className="field-row">
              <span>Approval mode</span>
              <select
                value={config.safety.mode}
                onChange={(e) => {
                  void api
                    .updateConfig({
                      safety: { ...config.safety, mode: e.target.value as AppConfig['safety']['mode'] },
                    })
                    .then(setConfig);
                }}
              >
                <option value="hands-free">Hands-free (still confirms risky actions)</option>
                <option value="ask-for-risky">Ask for risky actions</option>
                <option value="ask-always">Ask before every action</option>
              </select>
            </label>
            <h4>Whitelisted Action Classes (bypass confirmation)</h4>
            {RISK_CLASSES.map((rc) => {
              const checked = config.safety.whitelistedClasses.includes(rc.id);
              return (
                <label key={rc.id} className="field-row">
                  <span>{rc.label}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...config.safety.whitelistedClasses, rc.id]
                        : config.safety.whitelistedClasses.filter((c) => c !== rc.id);
                      void api
                        .updateConfig({ safety: { ...config.safety, whitelistedClasses: next } })
                        .then(setConfig);
                    }}
                  />
                </label>
              );
            })}
            <p className="muted">
              Password fields are always hard-blocked regardless of mode. Kill switch: <code>Esc</code>.
            </p>
          </section>
        )}

        {tab === 'logs' && (
          <section className="page-stack">
            <div className="card">
              <div className="card-header">
                <h3>Provider Attempt Logs ({attempts.length})</h3>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyDiagnostics()}
                  >
                    Copy diagnostics
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => void refreshLogs()}>
                    Refresh
                  </button>
                </div>
              </div>
              {attempts.length === 0 ? (
                <p className="muted">No provider attempts logged yet.</p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Chain</th>
                      <th>Provider / Model</th>
                      <th>Outcome</th>
                      <th>Latency</th>
                      <th>Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attempts.map((a) => (
                      <tr key={a.id}>
                        <td>{new Date(a.timestamp).toLocaleTimeString()}</td>
                        <td>{a.capability}</td>
                        <td>
                          {a.providerId} / <code>{a.modelId}</code>
                        </td>
                        <td>{a.outcome}</td>
                        <td>{a.latencyMs}ms</td>
                        <td className="muted">{a.errorMessage ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="card">
              <h3>Action Audit Log ({audit.length})</h3>
              {audit.length === 0 ? (
                <p className="muted">No desktop actions recorded yet.</p>
              ) : (
                <ul className="task-list">
                  {audit.map((entry) => (
                    <li key={entry.id} className="task-item">
                      <span>
                        <strong>{entry.tool}</strong>: {entry.summary}
                      </span>
                      <span className="cap-badge">{entry.riskLevel}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {tab === 'settings' && config && (
          <section className="card page-stack">
            <h3>General Settings</h3>
            <label className="field-row">
              <span>Theme</span>
              <select
                value={config.theme}
                onChange={(e) => {
                  void api
                    .updateConfig({ theme: e.target.value as 'dark' | 'light' | 'auto' })
                    .then(setConfig);
                }}
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="auto">Auto (system)</option>
              </select>
            </label>
            <label className="field-row">
              <span>Reduce motion (respects OS prefers-reduced-motion)</span>
              <AnimatedSwitch
                label="Reduce motion"
                checked={config.reduceMotion}
                onCheckedChange={(checked) => {
                  void api.updateConfig({ reduceMotion: checked }).then(setConfig);
                }}
              />
            </label>
            <label className="field-row">
              <span>Use Mock Desktop (safe demo mode)</span>
              <input
                type="checkbox"
                checked={config.useMockDesktop}
                onChange={(e) => {
                  void handleSetDriverMode(e.target.checked);
                }}
              />
            </label>
            <label className="field-row">
              <span>Allow Mock provider fallback (even when real keys exist)</span>
              <input
                type="checkbox"
                checked={config.allowMockProvider}
                onChange={(e) => {
                  void api.updateConfig({ allowMockProvider: e.target.checked }).then(setConfig);
                }}
              />
            </label>
            <label className="field-row">
              <span>Set-of-Marks UI element grounding overlay</span>
              <input
                type="checkbox"
                checked={config.setOfMarksOverlay}
                onChange={(e) => {
                  void api.updateConfig({ setOfMarksOverlay: e.target.checked }).then(setConfig);
                }}
              />
            </label>
            <p className="muted">
              Hotkeys: Floating Bar <code>{config.hotkeys.floatingBar}</code> · Push-to-Talk{' '}
              <code>{config.hotkeys.pushToTalk}</code> · Kill Switch{' '}
              <code>{config.hotkeys.killSwitch}</code>
            </p>
          </section>
        )}
        {tab === 'tasks' && <TasksPanel api={api} />}
        {tab === 'agents' && <AgentsPanel api={api} />}
        {tab === 'capabilities' && <CapabilitiesPanel api={api} />}
        {tab === 'quota' && <QuotaPanel api={api} />}
        {tab === 'routines' && <RoutinesPanel api={api} />}
        {tab === 'workspaces' && <WorkspacesPanel api={api} />}
        {tab === 'memory' && <MemoryPanel api={api} />}
        {tab === 'research' && <ResearchPanel api={api} />}
        {tab === 'navigator' && <NavigatorPanel api={api} />}
        {tab === 'coder' && <CoderPanel api={api} />}
        </main>
      </div>
    </MotionConfig>
  );
}
