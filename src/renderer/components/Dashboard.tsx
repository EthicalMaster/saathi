import { useEffect, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { Toaster, toast as sonnerToast } from 'sonner';
import {
  Activity,
  Home,
  Link2,
  Mic,
  Settings,
  Square,
  X,
} from 'lucide-react';
import { BRAND } from '@shared/brand';
import type { ZypApi, SecretStatusMap } from '@shared/ipc';
import type { AppConfig, ChainEntry, ChainKey } from '@shared/schemas';
import type {
  ActionAuditEntry,
  AgentStatusEvent,
  AttemptLogEntry,
  Capability,
  HealthStatus,
  LatencyStatsView,
  ModelInfo,
  ProbeResponse,
  ProviderId,
  ProviderRefreshProgressEvent,
  SelfCheckResult,
  TaskSummary,
  WakeStatus,
} from '@shared/types';
import {
  AgentsPanel,
  AwarenessPanel,
  CapabilitiesPanel,
  CoderPanel,
  LearningPanel,
  MemoryPanel,
  NavigatorPanel,
  QuotaPanel,
  ResearchPanel,
  RoutinesPanel,
  TasksPanel,
  WorkspacesPanel,
} from './Phase3Panels';
import { AnimatedSwitch, CommandPalette } from './UiPrimitives';
import { VoiceLab } from './VoiceLab';

export type DashboardTab = 'home' | 'activity' | 'voice' | 'connections' | 'settings';
type ActivitySubTab = 'tasks' | 'memory' | 'routines' | 'research' | 'navigator' | 'coder' | 'logs';

const SIMPLE_NAV: Array<{ id: DashboardTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'connections', label: 'Connections', icon: Link2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const PROVIDERS: Array<{ id: ProviderId; label: string; needsKey: boolean; paid?: boolean }> = [
  { id: 'groq', label: 'Groq', needsKey: true },
  { id: 'gemini', label: 'Gemini', needsKey: true },
  { id: 'openrouter', label: 'OpenRouter', needsKey: true },
  { id: 'anthropic', label: 'Anthropic', needsKey: true, paid: true },
  { id: 'deepseek', label: 'DeepSeek', needsKey: true, paid: true },
  { id: 'openai-compat', label: 'OpenAI-Compatible', needsKey: true, paid: true },
  { id: 'ollama', label: 'Ollama (Local)', needsKey: false },
];

const CHAIN_KEYS: ChainKey[] = ['vision+tools', 'vision', 'text+tools', 'text', 'stt', 'tts'];

function greetingForHour(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function simpleStatusLabel(phase: AgentStatusEvent['phase']): string {
  if (phase === 'listening' || phase === 'transcribing') return 'Listening';
  if (phase === 'thinking' || phase === 'observing' || phase === 'acting' || phase === 'verifying') return 'Working';
  if (phase === 'awaiting_confirmation') return 'Confirm';
  if (phase === 'error') return 'Attention';
  return 'Ready';
}

interface DashboardProps {
  api: ZypApi;
  status: AgentStatusEvent;
  onStatusChange: (evt: AgentStatusEvent) => void;
}

export function Dashboard({ api, status, onStatusChange }: DashboardProps): JSX.Element {
  const [tab, setTab] = useState<DashboardTab>('home');
  const [activityTab, setActivityTab] = useState<ActivitySubTab>('tasks');
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [secrets, setSecrets] = useState<SecretStatusMap | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [attempts, setAttempts] = useState<AttemptLogEntry[]>([]);
  const [audit, setAudit] = useState<ActionAuditEntry[]>([]);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [selectedTask, setSelectedTask] = useState<TaskSummary | null>(null);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus | null>(null);
  const [latencyStats, setLatencyStats] = useState<LatencyStatsView | null>(null);
  const [health, setHealth] = useState<Partial<Record<ProviderId, HealthStatus>>>({});
  const [keyDrafts, setKeyDrafts] = useState<Partial<Record<ProviderId, string>>>({});
  const [showConnDetails, setShowConnDetails] = useState(false);
  const [showSettingsDetails, setShowSettingsDetails] = useState(false);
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
  const [selfCheck, setSelfCheck] = useState<SelfCheckResult | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [feedbackDraft, setFeedbackDraft] = useState('');

  const notify = (msg: string) => sonnerToast(msg);

  useEffect(() => {
    void (async () => {
      const [cfg, sec, mdl, log, aud, tsk, wk, lat] = await Promise.all([
        api.getConfig(),
        api.getSecretStatus(),
        api.listModels(),
        api.getAttemptLogs(),
        api.getAuditLogs(),
        api.getRecentTasks(),
        api.getVoiceStatus(),
        api.getLatencyStats(),
      ]);
      setConfig(cfg);
      setSecrets(sec);
      setModels(mdl);
      setAttempts(log);
      setAudit(aud);
      setTasks(tsk);
      setWakeStatus(wk);
      setLatencyStats(lat);
    })();
    const unsubRefresh = api.onRefreshProgress((evt) => {
      setRefreshProgress((prev) => ({ ...prev, [evt.providerId]: evt }));
    });
    const unsubCfg = api.onConfigUpdated((nextCfg) => setConfig(nextCfg));
    const unsubPartial = api.onVoicePartialText(({ text }) => {
      if (text) setCommandInput(text);
    });
    return () => {
      unsubRefresh();
      unsubCfg();
      unsubPartial();
    };
  }, [api]);

  useEffect(() => {
    if (
      status.phase === 'idle' ||
      status.phase === 'done' ||
      status.phase === 'error' ||
      status.phase === 'aborted' ||
      status.phase === 'transcribing' ||
      status.phase === 'thinking'
    ) {
      setMicActive(false);
    }
  }, [status.phase]);

  const refreshLogs = async () => {
    const [log, aud, tsk, lat] = await Promise.all([
      api.getAttemptLogs(),
      api.getAuditLogs(),
      api.getRecentTasks(),
      api.getLatencyStats(),
    ]);
    setAttempts(log);
    setAudit(aud);
    setTasks(tsk);
    setLatencyStats(lat);
  };

  const handleRunCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd) return;
    onStatusChange({ phase: 'thinking', message: cmd });
    await api.runCommand(cmd);
    setCommandInput('');
    await refreshLogs();
  };

  const handleQuickMic = async () => {
    const next = !micActive;
    setMicActive(next);
    if (next) {
      onStatusChange({ phase: 'listening', message: 'Listening...' });
      await api.startVoiceCapture('tap');
    } else {
      await api.stopVoiceCapture();
      window.setTimeout(() => void refreshLogs(), 600);
    }
  };

  const handleSaveKey = async (providerId: ProviderId) => {
    const draft = keyDrafts[providerId]?.trim() ?? '';
    if (!draft) return;
    const updated = await api.setSecret(providerId, draft);
    setSecrets(updated);
    setKeyDrafts((prev) => ({ ...prev, [providerId]: '' }));
    notify(`Saved ${providerId} key.`);
  };

  const handleTestProvider = async (providerId: ProviderId) => {
    const res = await api.checkProviderHealth(providerId);
    setHealth((prev) => ({ ...prev, [providerId]: res }));
    notify(`${providerId}: ${res.ok ? 'Connected' : res.message ?? 'Unavailable'}`);
  };

  const handleRefreshModels = async () => {
    setRefreshing(true);
    try {
      const response = await api.refreshModels();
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
      notify(`Models refreshed: ${response.models.length} available.`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleProbeAndConfigure = async () => {
    setProbing(true);
    try {
      await handleRefreshModels();
      const res = await api.probeModels();
      setProbeResponse(res);
      const updated = await api.autoConfigureChains();
      setConfig(updated);
      notify(`Auto-configured from ${res.results.filter((r) => r.ok).length} verified model(s).`);
    } finally {
      setProbing(false);
    }
  };

  const handleSetDriverMode = async (useMock: boolean) => {
    if (!config) return;
    if (!useMock && !config.realDesktopConfirmed) {
      const ok = window.confirm(
        'Enable real desktop control? Zyp defaults to Ask-for-risky, and Esc stops immediately.',
      );
      if (!ok) return;
      const updated = await api.updateConfig({ useMockDesktop: false, realDesktopConfirmed: true });
      setConfig(updated);
      notify('Real desktop enabled.');
      return;
    }
    const updated = await api.updateConfig({ useMockDesktop: useMock });
    setConfig(updated);
  };

  const moveChainEntry = async (key: ChainKey, idx: number, dir: -1 | 1) => {
    if (!config) return;
    const list = [...(config.chains[key] ?? [])];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const [item] = list.splice(idx, 1);
    if (!item) return;
    list.splice(target, 0, item);
    setConfig(await api.updateChain(key, list as ChainEntry[]));
  };

  const untaggedCount = models.filter((m) => m.capabilities.includes('untagged')).length;
  const filteredModels = models.filter((m) => {
    const isUntagged = m.capabilities.includes('untagged');
    if (!showAll && isUntagged && capFilter !== 'untagged') return false;
    const matchesSearch =
      !modelSearch.trim() ||
      m.id.toLowerCase().includes(modelSearch.toLowerCase()) ||
      m.providerId.toLowerCase().includes(modelSearch.toLowerCase());
    const matchesCap = capFilter === 'all' || m.capabilities.includes(capFilter);
    return matchesSearch && matchesCap;
  });

  const prefersLight =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches;
  const resolvedTheme =
    config?.theme === 'auto' || !config?.theme
      ? prefersLight
        ? 'paper'
        : 'aurora'
      : config.theme;
  const reduceMotion = Boolean(config?.reduceMotion);
  const statusLabel = simpleStatusLabel(status.phase);
  const setupIncomplete = Boolean(config && !config.onboardingCompleted);

  const paletteItems = [
    ...SIMPLE_NAV.map((t) => ({
      id: `tab-${t.id}`,
      label: t.label,
      group: 'Navigate',
      onSelect: () => setTab(t.id),
    })),
    {
      id: 'act-orb',
      label: 'Toggle Floating Orb (Ctrl+Space)',
      group: 'Action',
      onSelect: () => void api.toggleFloatingBar(),
    },
    {
      id: 'act-stop',
      label: 'Stop Voice & Active Task',
      group: 'Action',
      onSelect: () => void api.stopVoice(),
    },
  ];

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <Toaster position="bottom-right" theme={resolvedTheme === 'paper' || resolvedTheme === 'light' ? 'light' : 'dark'} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />
      <div
        className={`dashboard theme-${resolvedTheme}`}
        data-reduce-motion={reduceMotion ? 'true' : 'false'}
      >
        <aside className="sidebar" aria-label="Primary navigation">
          <div className="sidebar-brand">
            <span className="brand-orb-dot" aria-hidden="true" />
            <h1>{BRAND.name}</h1>
          </div>
          <nav className="nav-list">
            {SIMPLE_NAV.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="sidebar-footer">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void api.toggleFloatingBar()}
            >
              Show orb
            </button>
          </div>
        </aside>

        <main className="main-content">
          {status.phase === 'awaiting_confirmation' && status.confirmationId && (
            <div className="card confirm-banner" role="alert">
              <strong>Confirmation required:</strong> {status.message}
              <div className="btn-group">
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
              className="home-wrap"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16 }}
            >
              <div className="home-header">
                <h2>{greetingForHour()}</h2>
                <div className="btn-group">
                  <span className={`status-chip status-chip-${statusLabel.toLowerCase()}`}>
                    <span className="status-dot" aria-hidden="true" />
                    {statusLabel}
                  </span>
                  {statusLabel === 'Working' || statusLabel === 'Listening' ? (
                    <button type="button" className="btn-danger" onClick={() => void api.stopVoice()}>
                      <Square size={12} /> Stop
                    </button>
                  ) : null}
                </div>
              </div>

              <form className="card home-cmd-card" onSubmit={(e) => void handleRunCommand(e)}>
                <button
                  type="button"
                  className={`btn-secondary ${micActive ? 'btn-mic-live' : ''}`}
                  aria-label={micActive ? 'Stop listening' : 'Tap to speak'}
                  onClick={() => void handleQuickMic()}
                >
                  <Mic size={16} />
                </button>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder={
                    micActive ? 'Listening… speak now' : 'Ask Zyp in Hindi, Hinglish, or English...'
                  }
                  aria-label="Command input"
                />
                <button type="submit" className="btn-primary">
                  Run
                </button>
              </form>

              <div className="card stack">
                <div className="row-between">
                  <span className="muted small">Recent tasks</span>
                  <button type="button" className="btn-ghost" onClick={() => setTab('activity')}>
                    View all
                  </button>
                </div>
                {tasks.length === 0 ? (
                  <p className="muted">
                    No tasks yet. Try &ldquo;open notepad&rdquo; or &ldquo;volume badhao&rdquo;.
                  </p>
                ) : (
                  <ul className="simple-task-list">
                    {tasks.slice(0, 3).map((t) => (
                      <li key={t.id}>
                        <button
                          type="button"
                          className="simple-task-row"
                          onClick={() => setSelectedTask(t)}
                        >
                          <span className="simple-task-title">{t.command}</span>
                          <span className="muted small">
                            {t.verdict} · {new Date(t.endedAt ?? t.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {setupIncomplete && (
                <div className="card row-between">
                  <div>
                    <strong>Finish setup</strong>
                    <p className="muted small">
                      Connect a provider key, choose your voice persona, and try the floating orb.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void api.updateConfig({ onboardingCompleted: true }).then(setConfig)}
                  >
                    Done
                  </button>
                </div>
              )}
            </motion.section>
          )}

          {tab === 'activity' && (
            <section className="page-stack">
              <div className="subtab-bar" role="tablist">
                {(
                  [
                    ['tasks', 'Tasks'],
                    ['memory', 'Memory'],
                    ['routines', 'Routines'],
                    ['research', 'Research & Office'],
                    ['navigator', 'Navigator'],
                    ['coder', 'Coder'],
                    ['logs', 'Logs'],
                  ] as Array<[ActivitySubTab, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={activityTab === id}
                    className={`subtab-btn ${activityTab === id ? 'active' : ''}`}
                    onClick={() => setActivityTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {activityTab === 'tasks' && <TasksPanel api={api} />}
              {activityTab === 'memory' && <MemoryPanel api={api} />}
              {activityTab === 'routines' && <RoutinesPanel api={api} />}
              {activityTab === 'research' && <ResearchPanel api={api} />}
              {activityTab === 'navigator' && <NavigatorPanel api={api} />}
              {activityTab === 'coder' && <CoderPanel api={api} />}
              {activityTab === 'logs' && (
                <div className="page-stack">
                  {latencyStats && (
                    <div className="card">
                      <h3>Stage latency (p50 / p95)</h3>
                      <div className="latency-grid">
                        {(['stt', 'understand', 'plan', 'tool', 'verify', 'total'] as const).map((k) => {
                          const s = latencyStats[k];
                          return (
                            <div key={k} className="card-subtle">
                              <strong>{k.toUpperCase()}</strong>
                              <div className="muted small">
                                {s.p50}ms / {s.p95}ms ({s.count})
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="card">
                    <div className="card-header">
                      <h3>Provider attempts ({attempts.length})</h3>
                      <div className="btn-group">
                        <button type="button" className="btn-secondary" onClick={() => void api.copyDiagnostics()}>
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
                            <th>Provider</th>
                            <th>Outcome</th>
                            <th>Latency</th>
                          </tr>
                        </thead>
                        <tbody>
                          {attempts.slice(-25).map((a) => (
                            <tr key={a.id}>
                              <td>{new Date(a.timestamp).toLocaleTimeString()}</td>
                              <td>{a.capability}</td>
                              <td>{a.providerId}</td>
                              <td>{a.outcome}</td>
                              <td>{a.latencyMs}ms</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <div className="card">
                    <h3>Action audit ({audit.length})</h3>
                    {audit.length === 0 ? (
                      <p className="muted">No desktop actions yet.</p>
                    ) : (
                      <ul className="simple-task-list">
                        {audit.slice(-20).map((e) => (
                          <li key={e.id} className="row-between card-subtle">
                            <span className="small">
                              <strong>{e.tool}</strong>: {e.summary}
                            </span>
                            <span className="badge">{e.riskLevel}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {tab === 'voice' && config && (
            <VoiceLab
              api={api}
              config={config}
              wakeStatus={wakeStatus}
              onConfigUpdate={setConfig}
              onNotify={notify}
            />
          )}

          {tab === 'connections' && (
            <section className="page-stack">
              <div className="card stack">
                <div className="card-header">
                  <div>
                    <h3>Connections</h3>
                    <p className="muted">Connect API keys. Free providers stay first by default.</p>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={probing}
                    onClick={() => void handleProbeAndConfigure()}
                  >
                    {probing ? 'Configuring…' : 'Auto-configure'}
                  </button>
                </div>

                <div className="stack">
                  {PROVIDERS.map((p) => {
                    const sec = secrets?.[p.id];
                    const h = health[p.id];
                    return (
                      <div key={p.id} className="provider-row">
                        <div className="provider-row-name">
                          <span className={`status-dot ${sec?.configured ? 'dot-ok' : 'dot-idle'}`} />
                          <strong>{p.label}</strong>
                          {p.paid && <span className="badge">Paid</span>}
                          {h && (
                            <span className="muted small">
                              {h.ok ? `OK ${h.latencyMs ?? 0}ms` : 'Failed'}
                            </span>
                          )}
                        </div>
                        <div className="provider-row-actions">
                          {p.needsKey && (
                            <input
                              type="password"
                              aria-label={`${p.label} API key`}
                              placeholder={sec?.configured ? `Configured (${sec.masked})` : `Paste key`}
                              value={keyDrafts[p.id] ?? ''}
                              onChange={(e) =>
                                setKeyDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                            />
                          )}
                          {p.needsKey && (
                            <button type="button" className="btn-secondary" onClick={() => void handleSaveKey(p.id)}>
                              Save
                            </button>
                          )}
                          <button type="button" className="btn-secondary" onClick={() => void handleTestProvider(p.id)}>
                            Test
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setShowConnDetails((s) => !s)}
                >
                  {showConnDetails ? 'Hide details' : 'Show details (models, chains, spend caps)'}
                </button>
              </div>

              {showConnDetails && config && (
                <>
                  <div className="card stack">
                    <div className="row-between">
                      <h3>Models ({filteredModels.length}/{models.length})</h3>
                      <div className="btn-group">
                        <button type="button" className="btn-secondary" disabled={refreshing} onClick={() => void handleRefreshModels()}>
                          {refreshing ? 'Refreshing…' : 'Refresh Models'}
                        </button>
                        <label className="small checkbox-inline">
                          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                          Show all ({untaggedCount} untagged)
                        </label>
                      </div>
                    </div>
                    {probeResponse && (
                      <p className="muted small">
                        Probed {probeResponse.probeCallsUsed}/{probeResponse.maxProbeCalls} ·{' '}
                        {probeResponse.results.filter((r) => r.ok).length} working
                      </p>
                    )}
                    {Object.keys(refreshProgress).length > 0 && (
                      <div className="stack">
                        {PROVIDERS.map((p) => {
                          const entry = refreshProgress[p.id];
                          if (!entry?.result) return null;
                          return (
                            <div key={p.id} className="row-between small">
                              <strong>{p.label}</strong>
                              <span className="muted">
                                {entry.result.ok
                                  ? `Found ${entry.result.foundCount}, shown ${entry.result.shownCount}`
                                  : entry.result.error}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="inline-form">
                      <input type="search" placeholder="Search models..." value={modelSearch} onChange={(e) => setModelSearch(e.target.value)} />
                      <select value={capFilter} onChange={(e) => setCapFilter(e.target.value as Capability | 'all')}>
                        <option value="all">All</option>
                        <option value="vision">vision</option>
                        <option value="tools">tools</option>
                        <option value="stt">stt</option>
                        <option value="tts">tts</option>
                        <option value="untagged">untagged</option>
                      </select>
                    </div>
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Provider</th>
                            <th>Model</th>
                            <th>Caps</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredModels.slice(0, 60).map((m) => (
                            <tr key={`${m.providerId}:${m.id}`}>
                              <td>{m.providerId}</td>
                              <td><code>{m.id}</code></td>
                              <td>{m.capabilities.join(', ')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <form
                      className="inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!customModelId.trim()) return;
                        void api
                          .addCustomModel({
                            id: customModelId.trim(),
                            providerId: customModelProvider,
                            name: customModelId.trim(),
                            capabilities: ['text', 'vision', 'tools'],
                            source: 'user',
                          })
                          .then((next) => {
                            setModels(next);
                            setCustomModelId('');
                          });
                      }}
                    >
                      <select value={customModelProvider} onChange={(e) => setCustomModelProvider(e.target.value as ProviderId)}>
                        {PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                      <input placeholder="Custom model ID" value={customModelId} onChange={(e) => setCustomModelId(e.target.value)} />
                      <button type="submit" className="btn-secondary">Add</button>
                    </form>
                  </div>

                  <div className="card stack">
                    <h3>Fallback Chains</h3>
                    {CHAIN_KEYS.map((key) => (
                      <div key={key} className="card-subtle">
                        <strong className="small">{key}</strong>
                        <ul className="simple-task-list">
                          {(config.chains[key] ?? []).map((entry, idx) => (
                            <li key={`${entry.providerId}:${entry.modelId}:${idx}`} className="row-between small">
                              <span>{entry.providerId} / <code>{entry.modelId}</code></span>
                              <span className="btn-group">
                                <button type="button" className="btn-ghost" disabled={idx === 0} onClick={() => void moveChainEntry(key, idx, -1)}>↑</button>
                                <button type="button" className="btn-ghost" disabled={idx === (config.chains[key]?.length ?? 0) - 1} onClick={() => void moveChainEntry(key, idx, 1)}>↓</button>
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

          {tab === 'settings' && config && (
            <section className="page-stack">
              <div className="card stack">
                <h3>Settings</h3>
                <div className="field-row">
                  <label htmlFor="theme-select">Theme</label>
                  <select
                    id="theme-select"
                    value={config.theme}
                    onChange={(e) => {
                      void api
                        .updateConfig({ theme: e.target.value as AppConfig['theme'] })
                        .then(setConfig);
                    }}
                  >
                    <option value="auto">Auto (system)</option>
                    <option value="aurora">Aurora (dark)</option>
                    <option value="paper">Paper (light)</option>
                    <option value="midnight">Midnight (AMOLED)</option>
                  </select>
                </div>
                <div className="field-row">
                  <span>Desktop driver</span>
                  <div className="segmented" role="group" aria-label="Desktop driver mode">
                    <button type="button" className={config.useMockDesktop ? 'active' : ''} onClick={() => void handleSetDriverMode(true)}>Mock</button>
                    <button type="button" className={!config.useMockDesktop ? 'active' : ''} onClick={() => void handleSetDriverMode(false)}>Real</button>
                  </div>
                </div>
                <div className="field-row">
                  <label htmlFor="safety-select">Safety approvals</label>
                  <select
                    id="safety-select"
                    value={config.safety.mode}
                    onChange={(e) => {
                      void api
                        .updateConfig({
                          safety: { ...config.safety, mode: e.target.value as AppConfig['safety']['mode'] },
                        })
                        .then(setConfig);
                    }}
                  >
                    <option value="ask-for-risky">Ask for risky actions</option>
                    <option value="hands-free">Hands-free (confirm risky)</option>
                    <option value="ask-always">Ask always</option>
                  </select>
                </div>
                <div className="field-row">
                  <span>Reduce motion</span>
                  <AnimatedSwitch
                    label="Reduce motion"
                    checked={config.reduceMotion}
                    onCheckedChange={(checked) => void api.updateConfig({ reduceMotion: checked }).then(setConfig)}
                  />
                </div>
                <div className="field-row">
                  <span>Advanced mode</span>
                  <AnimatedSwitch
                    label="Advanced mode"
                    checked={Boolean(config.advancedMode)}
                    onCheckedChange={(checked) => void api.updateConfig({ advancedMode: checked }).then(setConfig)}
                  />
                </div>
                <div className="row-between">
                  <button type="button" className="btn-ghost" onClick={() => setShowSettingsDetails((s) => !s)}>
                    {showSettingsDetails ? 'Hide details' : 'Show details (self-check, workspaces, quota, tools)'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void api.runSelfCheck().then(setSelfCheck)}
                  >
                    Run self-check
                  </button>
                </div>
                {selfCheck && (
                  <p className="muted small">
                    Self-check ({selfCheck.driverMode}): {selfCheck.ok ? 'PASS' : 'Check needed'}
                  </p>
                )}
              </div>

              {(showSettingsDetails || config.advancedMode) && (
                <>
                  <AwarenessPanel api={api} />
                  <LearningPanel api={api} />
                  <QuotaPanel api={api} />
                  <WorkspacesPanel api={api} />
                  <CapabilitiesPanel api={api} />
                  <AgentsPanel api={api} />
                </>
              )}
            </section>
          )}
        </main>

        {selectedTask && (
          <div className="sheet-backdrop" onClick={() => setSelectedTask(null)}>
            <aside className="side-sheet" role="dialog" aria-label="Task details" onClick={(e) => e.stopPropagation()}>
              <div className="row-between">
                <h3>{selectedTask.command}</h3>
                <button type="button" className="btn-ghost" aria-label="Close" onClick={() => setSelectedTask(null)}>
                  <X size={16} />
                </button>
              </div>
              <p>{selectedTask.summary}</p>
              <p className="muted small">
                {selectedTask.verdict} · {selectedTask.driverMode} · {selectedTask.steps} step(s)
              </p>
              {selectedTask.providerId && (
                <p className="muted small">
                  Model: {selectedTask.providerId} / {selectedTask.modelId}
                </p>
              )}
              {selectedTask.latencyBreakdown && (
                <p className="muted small">Latency: {selectedTask.latencyBreakdown.totalMs} ms</p>
              )}
              <div className="stack card-subtle">
                <span className="muted small">Was this helpful?</span>
                <div className="btn-group">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      void api
                        .recordTaskFeedback({ taskId: selectedTask.id, command: selectedTask.command, rating: 'up' })
                        .then(() => notify('Thanks — noted as helpful.'));
                    }}
                  >
                    Thumbs up
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      void api
                        .recordTaskFeedback({
                          taskId: selectedTask.id,
                          command: selectedTask.command,
                          rating: 'down',
                          correction: feedbackDraft.trim() || undefined,
                        })
                        .then(() => {
                          setFeedbackDraft('');
                          notify('Saved feedback.');
                        });
                    }}
                  >
                    Thumbs down
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="What I meant (optional)..."
                  value={feedbackDraft}
                  onChange={(e) => setFeedbackDraft(e.target.value)}
                />
              </div>
            </aside>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
