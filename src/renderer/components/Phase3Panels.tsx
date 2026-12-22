import { useEffect, useState } from 'react';
import type { SaathiApi } from '@shared/ipc';
import type {
  AgentProfileDescriptor,
  CapabilityDescriptor,
  CoderResultView,
  MemorySearchHitView,
  MemoryStateView,
  NavigatorAnalysisView,
  QuotaSnapshotView,
  ResearchResultView,
  RoutineView,
  SikhaoStatusView,
  TaskJournalView,
} from '@shared/types';

export function CapabilitiesPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [caps, setCaps] = useState<CapabilityDescriptor[]>([]);
  useEffect(() => {
    void api.listCapabilities().then(setCaps);
  }, [api]);

  return (
    <section className="card">
      <h2>Capabilities ({caps.filter((c) => c.enabled).length}/{caps.length} enabled)</h2>
      <p className="muted">Toggle individual tools. Ask Saathi &ldquo;what can you do?&rdquo; to read this live list.</p>
      <div className="stack">
        {caps.map((c) => (
          <div key={c.name} className="row-between card-subtle">
            <div>
              <strong>{c.name}</strong> <span className="badge">{c.riskLevel}</span>
              <div className="muted small">{c.description}</div>
              <div className="muted small">Examples: {c.examples.join(' · ')}</div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={c.enabled}
                onChange={(e) => void api.toggleCapability(c.name, e.target.checked).then(setCaps)}
              />
              <span>{c.enabled ? 'On' : 'Off'}</span>
            </label>
          </div>
        ))}
      </div>
    </section>
  );
}

export function QuotaPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [snap, setSnap] = useState<QuotaSnapshotView | null>(null);
  const load = () => void api.getQuotaSnapshot().then(setSnap);
  useEffect(load, [api]);

  return (
    <section className="card">
      <div className="row-between">
        <h2>Quota &amp; Rate Limits</h2>
        <button type="button" className="btn-ghost" onClick={load}>Refresh</button>
      </div>
      {!snap ? (
        <p className="muted">Loading quota…</p>
      ) : (
        <>
          <p className="muted">
            Tokens today: <strong>{snap.totalTokensToday}</strong> · Paused tasks:{' '}
            <strong>{snap.pausedTasks}</strong>
          </p>
          {snap.buckets.length === 0 ? (
            <p className="muted">No provider calls recorded yet in this session.</p>
          ) : (
            <div className="stack">
              {snap.buckets.map((b) => (
                <div key={b.key} className="card-subtle">
                  <div className="row-between">
                    <strong>{b.providerId} / {b.modelId}</strong>
                    <span className="badge">429s: {b.recent429s}</span>
                  </div>
                  <div className="muted small">
                    RPM remaining: {b.remainingRequests}/{b.limits.rpm} · TPM remaining:{' '}
                    {b.remainingTokens}/{b.limits.tpm} · Today: {b.requestsToday} req / {b.tokensToday} tok
                    {b.cooldownMsRemaining > 0 ? ` · Cooldown ${Math.ceil(b.cooldownMsRemaining / 1000)}s` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function RoutinesPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [routines, setRoutines] = useState<RoutineView[]>([]);
  const [sikhao, setSikhao] = useState<SikhaoStatusView>({ recording: false, actionCount: 0 });
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('');
  const [appCmd, setAppCmd] = useState('notepad');
  const [msg, setMsg] = useState('');

  const refresh = () => {
    void api.listRoutines().then(setRoutines);
    void api.getSikhaoStatus().then(setSikhao);
  };
  useEffect(refresh, [api]);

  return (
    <section className="card">
      <h2>Routines &amp; Sikhao</h2>
      <div className="card-subtle stack">
        <div className="row-between">
          <div>
            <strong>Sikhao (Teach by doing)</strong>
            <div className="muted small">
              {sikhao.recording
                ? `Recording actions (${sikhao.actionCount} captured — passwords & OTPs skipped)`
                : 'Idle — say "Saathi, seekho" or start recording here.'}
            </div>
          </div>
          {sikhao.recording ? (
            <button
              type="button"
              className="btn-danger"
              onClick={() =>
                void api.stopSikhao('Recorded routine', 'my routine').then(() => {
                  setMsg('Sikhao recording saved.');
                  refresh();
                })
              }
            >
              Stop &amp; Save
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => void api.startSikhao().then(setSikhao)}>
              Start Sikhao
            </button>
          )}
        </div>
      </div>

      <div className="form-row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Routine name (e.g. Good Morning)" />
        <input value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="Trigger phrase" />
        <input value={appCmd} onChange={(e) => setAppCmd(e.target.value)} placeholder="App(s) comma-separated" />
        <button
          type="button"
          className="btn-primary"
          disabled={!name.trim() || !trigger.trim()}
          onClick={() =>
            void api
              .saveRoutine(
                name.trim(),
                trigger.trim(),
                name.trim(),
                appCmd.split(',').map((s) => s.trim()).filter(Boolean),
              )
              .then((list) => {
                setRoutines(list);
                setName('');
                setTrigger('');
                setMsg('Routine saved.');
              })
          }
        >
          Save Routine
        </button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
      <div className="stack">
        {routines.length === 0 ? (
          <p className="muted">No saved routines yet.</p>
        ) : (
          routines.map((r) => (
            <div key={r.id} className="row-between card-subtle">
              <div>
                <strong>{r.name}</strong> <span className="badge">{r.stepCount} steps</span>
                <div className="muted small">Say: &ldquo;{r.triggerPhrase}&rdquo;</div>
              </div>
              <div className="btn-group">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void api.runRoutine(r.id).then((res) => setMsg(`${res.verdict}: ${res.summary}`))}
                >
                  Run
                </button>
                <button type="button" className="btn-ghost" onClick={() => void api.deleteRoutine(r.id).then(setRoutines)}>
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

export function WorkspacesPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [folders, setFolders] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  useEffect(() => {
    void api.getWorkspaces().then(setFolders);
  }, [api]);

  return (
    <section className="card">
      <h2>Approved Workspaces &amp; Folders</h2>
      <p className="muted">Saathi file edits, scratch code files, and Coder runs are strictly restricted to these folders.</p>
      <div className="form-row">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Absolute folder path (e.g. C:\Projects\app)" />
        <button
          type="button"
          className="btn-primary"
          disabled={!draft.trim()}
          onClick={() =>
            void api.setWorkspaces([...folders, draft.trim()]).then((next) => {
              setFolders(next);
              setDraft('');
            })
          }
        >
          Add Folder
        </button>
      </div>
      <div className="stack">
        {folders.map((f) => (
          <div key={f} className="row-between card-subtle">
            <code>{f}</code>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void api.setWorkspaces(folders.filter((x) => x !== f)).then(setFolders)}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function MemoryPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [state, setState] = useState<MemoryStateView | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<MemorySearchHitView[]>([]);
  useEffect(() => {
    void api.getMemoryState().then(setState);
  }, [api]);

  return (
    <section className="card">
      <h2>Local Memory (Off by Default)</h2>
      {state && (
        <>
          <div className="row-between card-subtle">
            <div>
              <strong>{state.enabled ? 'Enabled' : 'Disabled'}</strong>
              <div className="muted small">
                Text-only · {state.entryCount} entries · {state.retentionDays}-day expiry · excludes banking, incognito, password managers &amp; gov logins
              </div>
            </div>
            <div className="btn-group">
              <button
                type="button"
                className={state.enabled ? 'btn-ghost' : 'btn-primary'}
                onClick={() => void api.setMemoryEnabled(!state.enabled).then(setState)}
              >
                {state.enabled ? 'Disable' : 'Enable'}
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() =>
                  void api.deleteAllMemory().then((next) => {
                    setState(next);
                    setHits([]);
                  })
                }
              >
                Delete Everything
              </button>
            </div>
          </div>
          <div className="form-row">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search memory (e.g. kal jo invoice dekha tha)..." />
            <button type="button" className="btn-primary" onClick={() => void api.searchMemory(query).then(setHits)}>
              Search
            </button>
          </div>
          <div className="stack">
            {hits.map((h) => (
              <div key={h.id} className="card-subtle">
                <strong>{h.title}</strong> <span className="badge">{h.source}</span>
                <div className="muted small">{h.snippet}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function AgentsPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [agents, setAgents] = useState<AgentProfileDescriptor[]>([]);
  useEffect(() => {
    void api.listAgents().then(setAgents);
  }, [api]);

  return (
    <section className="card">
      <h2>Agent Profiles (JSON Config)</h2>
      <p className="muted">All profiles execute through one shared AgentRuntime with allowlisted tools and budgets.</p>
      <div className="stack">
        {agents.map((a) => (
          <div key={a.id} className="card-subtle">
            <div className="row-between">
              <strong>{a.name} ({a.id})</strong>
              <span className="badge">tier: {a.preferredModelTier}</span>
            </div>
            <div className="muted small">
              Budgets: {a.budgets.steps} steps · {Math.round(a.budgets.timeMs / 1000)}s · {a.budgets.tokens} tok · Perception: L{a.perceptionLevels.join('/L')}
            </div>
            <div className="muted small">Tools: {a.allowedTools.join(', ')}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function TasksPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [journals, setJournals] = useState<TaskJournalView[]>([]);
  const load = () => void api.getTaskJournals().then(setJournals);
  useEffect(load, [api]);

  return (
    <section className="card">
      <div className="row-between">
        <h2>Task Journals</h2>
        <button type="button" className="btn-ghost" onClick={load}>Refresh</button>
      </div>
      {journals.length === 0 ? (
        <p className="muted">No persisted task journals yet.</p>
      ) : (
        <div className="stack">
          {journals.map((j) => (
            <div key={j.id} className="card-subtle">
              <div className="row-between">
                <strong>{j.goal}</strong>
                <span className={`badge badge-${j.status}`}>{j.status}</span>
              </div>
              <div className="muted small">
                Profile: {j.profileId} · Step {j.currentStep} · Checkpoints: {j.completedCheckpoints.length}
              </div>
              {j.report && (
                <div className="muted small">
                  Report: {j.report.why} (done: {j.report.done.length}, not done: {j.report.notDone.length})
                </div>
              )}
              {(j.status === 'running' || j.status === 'paused_quota') && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void api.resumeTaskJournal(j.id).then(load)}
                >
                  Resume
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function ResearchPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [topic, setTopic] = useState('');
  const [slides, setSlides] = useState(5);
  const [language, setLanguage] = useState('English');
  const [res, setRes] = useState<ResearchResultView | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <section className="card">
      <h2>Research &amp; Presentation Builder (.pptx)</h2>
      <div className="form-row">
        <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic (e.g. Solar Energy in India)" />
        <input type="number" min={3} max={15} value={slides} onChange={(e) => setSlides(Number(e.target.value))} aria-label="Slide count" />
        <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Deck language">
          <option value="English">English</option>
          <option value="Hindi">Hindi</option>
          <option value="Hinglish">Hinglish</option>
        </select>
        <button
          type="button"
          className="btn-primary"
          disabled={!topic.trim() || busy}
          onClick={() => {
            setBusy(true);
            void api
              .runResearch({ topic: topic.trim(), slideCount: slides, language })
              .then(setRes)
              .finally(() => setBusy(false));
          }}
        >
          {busy ? 'Generating…' : 'Build Deck'}
        </button>
      </div>
      {res && (
        <div className="card-subtle">
          <strong>{res.message}</strong>
          <div className="muted small">Output folder: <code>{res.outputDir}</code></div>
          <div className="muted small">PPTX: <code>{res.pptxPath}</code></div>
          {res.warnings.map((w, i) => (
            <div key={i} className="muted small">⚠ {w}</div>
          ))}
        </div>
      )}
    </section>
  );
}

export function NavigatorPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [url, setUrl] = useState('https://passportindia.gov.in');
  const [html, setHtml] = useState('');
  const [analysis, setAnalysis] = useState<NavigatorAnalysisView | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <section className="card">
      <h2>Navigator (Indian Government &amp; Multilingual Portals)</h2>
      <p className="muted">Trust checks domains, flags sensitive fields, shows preview tables, and NEVER solves CAPTCHAs/OTPs or auto-submits.</p>
      <div className="form-row">
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Portal URL" />
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            setConfirmed(false);
            void api.analyzeGovPage(url, html || undefined).then(setAnalysis);
          }}
        >
          Analyze Page
        </button>
      </div>
      <textarea
        rows={3}
        value={html}
        onChange={(e) => setHtml(e.target.value)}
        placeholder="Optional pasted HTML snippet to preview form fields…"
      />
      {analysis && (
        <div className="card-subtle stack">
          <div>
            <span className={`badge badge-${analysis.trust.level === 'official' ? 'completed' : 'failed'}`}>
              {analysis.trust.level.toUpperCase()}
            </span>{' '}
            <strong>{analysis.trust.message}</strong>
            <div className="muted small">Detected language: {analysis.language} · Never auto-submit: enforced</div>
          </div>
          {analysis.fields.length > 0 && (
            <>
              <table className="data-table">
                <thead>
                  <tr><th>Field</th><th>Action</th><th>Proposed / Note</th></tr>
                </thead>
                <tbody>
                  {analysis.fields.map((f, i) => (
                    <tr key={i}>
                      <td>{f.label}</td>
                      <td>{f.action === 'user_must_enter' ? 'User enters manually' : 'Fill after confirm'}</td>
                      <td>{f.note ?? f.proposedValue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <label className="switch-label">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                <span>I reviewed the field preview table (never submits automatically)</span>
              </label>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function CoderPanel({ api }: { api: SaathiApi }): JSX.Element {
  const [ws, setWs] = useState('');
  const [bug, setBug] = useState('');
  const [res, setRes] = useState<CoderResultView | null>(null);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    void api.getWorkspaces().then((list) => {
      if (list[0]) setWs(list[0]);
    });
  }, [api]);

  return (
    <section className="card">
      <h2>Coder Workspace</h2>
      <div className="form-row">
        <input value={ws} onChange={(e) => setWs(e.target.value)} placeholder="Approved workspace path" />
        <input value={bug} onChange={(e) => setBug(e.target.value)} placeholder="Bug or coding task description" />
        <button
          type="button"
          className="btn-primary"
          disabled={!ws.trim() || !bug.trim()}
          onClick={() => void api.runCoderTask({ workspaceDir: ws.trim(), bugDescription: bug.trim() }).then(setRes)}
        >
          Create Checkpoint
        </button>
      </div>
      {res && (
        <div className="card-subtle stack">
          <strong>{res.message}</strong>
          {res.diff && <pre className="code-block">{res.diff}</pre>}
          {res.checkpointRef && (
            <button
              type="button"
              className="btn-danger"
              onClick={() =>
                void api
                  .revertCoderCheckpoint(res.workspaceDir, res.checkpointRef!)
                  .then((r) => setStatusMsg(r.message))
              }
            >
              One-click Revert ({res.checkpointRef.slice(0, 7)})
            </button>
          )}
        </div>
      )}
      {statusMsg && <p className="muted small">{statusMsg}</p>}
    </section>
  );
}
