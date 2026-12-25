import { useEffect, useState } from 'react';
import type { ZypApi } from '@shared/ipc';
import type {
  AgentProfileDescriptor,
  AwarenessStatusView,
  CapabilityDescriptor,
  CoderResultView,
  MemorySearchHitView,
  MemoryStateView,
  MemoryTiersSnapshotView,
  NavigatorAnalysisView,
  OfficeTableResultView,
  QuotaSnapshotView,
  ResearchResultView,
  RoutineView,
  SikhaoStatusView,
  SpendSnapshotView,
  TaskJournalView,
  WriterDraftResultView,
} from '@shared/types';

export function CapabilitiesPanel({ api }: { api: ZypApi }): JSX.Element {
  const [caps, setCaps] = useState<CapabilityDescriptor[]>([]);
  useEffect(() => {
    void api.listCapabilities().then(setCaps);
  }, [api]);

  return (
    <section className="card">
      <h2>Capabilities ({caps.filter((c) => c.enabled).length}/{caps.length} enabled)</h2>
      <p className="muted">Toggle individual tools. Ask Zyp &ldquo;what can you do?&rdquo; to read this live list.</p>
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

export function QuotaPanel({ api }: { api: ZypApi }): JSX.Element {
  const [snap, setSnap] = useState<QuotaSnapshotView | null>(null);
  const [spend, setSpend] = useState<SpendSnapshotView | null>(null);
  const load = () => {
    void api.getQuotaSnapshot().then(setSnap);
    void api.getSpendSnapshot().then(setSpend);
  };
  useEffect(load, [api]);

  return (
    <section className="page-stack">
      <div className="card">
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
      </div>

      {spend && (
        <div className="card">
          <h3>Paid Provider Spend Ledger ({spend.dayKey})</h3>
          {Object.keys(spend.dailyUsd).length === 0 ? (
            <p className="muted">No paid API spend recorded today.</p>
          ) : (
            <div className="stack">
              {Object.entries(spend.dailyUsd).map(([pid, amt]) => (
                <div key={pid} className="row-between card-subtle">
                  <strong>{pid}</strong>
                  <span>
                    Today: ${amt.toFixed(5)} · Month ({spend.monthKey}): ${(spend.monthlyUsd[pid] ?? 0).toFixed(5)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function RoutinesPanel({ api }: { api: ZypApi }): JSX.Element {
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
                : 'Idle — say "Zyp, seekho" or start recording here.'}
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

export function WorkspacesPanel({ api }: { api: ZypApi }): JSX.Element {
  const [folders, setFolders] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  useEffect(() => {
    void api.getWorkspaces().then(setFolders);
  }, [api]);

  return (
    <section className="card">
      <h2>Approved Workspaces &amp; Folders</h2>
      <p className="muted">Zyp file edits, scratch code files, and Coder runs are strictly restricted to these folders.</p>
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

export function MemoryPanel({ api }: { api: ZypApi }): JSX.Element {
  const [state, setState] = useState<MemoryStateView | null>(null);
  const [tiers, setTiers] = useState<MemoryTiersSnapshotView | null>(null);
  const [factDraft, setFactDraft] = useState('');
  const [tierMsg, setTierMsg] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<MemorySearchHitView[]>([]);

  useEffect(() => {
    void api.getMemoryState().then(setState);
    void api.getMemoryTiers().then(setTiers);
  }, [api]);

  return (
    <section className="page-stack">
      <div className="card stack">
        <div className="card-header">
          <div>
            <h2>Local Memory Tiers (Working, Episodic, Semantic, Skills)</h2>
            <p className="muted small">
              Always local · sensitive facts (passwords, Aadhaar/PAN, bank details) are never saved.
            </p>
          </div>
          <div className="btn-group">
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                void api.exportMemoryTiers().then((json) => {
                  void navigator.clipboard?.writeText(json);
                  setTierMsg(`Exported memory snapshot (${json.length} bytes) to clipboard.`);
                })
              }
            >
              Export JSON
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() =>
                void api.forgetAllMemoryTiers().then((next) => {
                  setTiers(next);
                  setTierMsg('Cleared all local memory tiers.');
                })
              }
            >
              Forget Everything
            </button>
          </div>
        </div>
        {tierMsg && <p className="muted small">{tierMsg}</p>}
        {tiers && (
          <>
            <div className="card-subtle">
              <strong>Working Memory</strong>
              <div className="muted small">
                App: <code>{tiers.working.activeApp ?? 'none'}</code> · File:{' '}
                <code>{tiers.working.activeFile ?? 'none'}</code> · Goal stack: {tiers.goalStack.length}
              </div>
            </div>

            <div className="card-subtle stack">
              <strong>Semantic Facts ({tiers.semantic.length})</strong>
              <div className="form-row">
                <input
                  value={factDraft}
                  onChange={(e) => setFactDraft(e.target.value)}
                  placeholder='Add a fact (e.g. "mera favorite browser Edge hai")'
                />
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!factDraft.trim()}
                  onClick={() =>
                    void api.addMemoryFact(`fact_${Date.now()}`, factDraft.trim()).then((r) => {
                      setTiers(r.snapshot);
                      setFactDraft('');
                      setTierMsg(
                        r.stored
                          ? 'Saved fact locally.'
                          : 'Refused to save sensitive personal or financial information.',
                      );
                    })
                  }
                >
                  Save Fact
                </button>
              </div>
              {tiers.semantic.map((f) => (
                <div key={f.key} className="row-between">
                  <span className="small">{f.value}</span>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => void api.forgetMemoryFact(f.key).then(setTiers)}
                  >
                    Forget
                  </button>
                </div>
              ))}
            </div>

            <div className="card-subtle stack">
              <strong>Reusable Skills ({tiers.skills.length})</strong>
              {tiers.skills.length === 0 ? (
                <p className="muted small">Verified multi-step plans are stored here automatically for zero-token replay.</p>
              ) : (
                tiers.skills.map((s) => (
                  <div key={s.id} className="row-between">
                    <span className="small">{s.intent}</span>
                    <span className="badge">
                      ok {s.successCount} / fail {s.failureCount}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="card-subtle stack">
              <strong>Episodic History ({tiers.episodic.length}/50)</strong>
              {tiers.episodic.length === 0 ? (
                <p className="muted small">No recent tasks remembered yet.</p>
              ) : (
                tiers.episodic.slice(0, 8).map((e) => (
                  <div key={e.id} className="row-between">
                    <span className="small">
                      <strong>{e.goal}</strong> — {e.summary}
                    </span>
                    <span className="badge">{e.result}</span>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h3>Opt-In Text Memory (Phase F — Off by Default)</h3>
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
      </div>
    </section>
  );
}

export function AgentsPanel({ api }: { api: ZypApi }): JSX.Element {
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

export function TasksPanel({ api }: { api: ZypApi }): JSX.Element {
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

export function ResearchPanel({ api }: { api: ZypApi }): JSX.Element {
  const [topic, setTopic] = useState('');
  const [slides, setSlides] = useState(5);
  const [language, setLanguage] = useState('English');
  const [res, setRes] = useState<ResearchResultView | null>(null);
  const [busy, setBusy] = useState(false);
  const [draftPurpose, setDraftPurpose] = useState('');
  const [draftLang, setDraftLang] = useState<'en' | 'hi' | 'hinglish'>('hinglish');
  const [draft, setDraft] = useState<WriterDraftResultView | null>(null);
  const [officeFile, setOfficeFile] = useState('expense-summary');
  const [officeRes, setOfficeRes] = useState<OfficeTableResultView | null>(null);

  return (
    <section className="page-stack">
      <div className="card">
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
              <div key={i} className="muted small">Note: {w}</div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h3>Writer (Draft Only — Never Auto-Sends)</h3>
        <div className="form-row">
          <input value={draftPurpose} onChange={(e) => setDraftPurpose(e.target.value)} placeholder="Purpose (e.g. reschedule tomorrow meeting to 11 AM)" />
          <select value={draftLang} onChange={(e) => setDraftLang(e.target.value as 'en' | 'hi' | 'hinglish')} aria-label="Draft language">
            <option value="hinglish">Hinglish</option>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </select>
          <button
            type="button"
            className="btn-secondary"
            disabled={!draftPurpose.trim()}
            onClick={() => void api.createWriterDraft({ purpose: draftPurpose.trim(), language: draftLang }).then(setDraft)}
          >
            Generate Draft
          </button>
        </div>
        {draft && (
          <div className="card-subtle stack">
            <strong>Subject: {draft.subject}</strong>
            <pre className="code-block">{draft.body}</pre>
            <span className="badge">Draft ready — review manually (auto-send blocked)</span>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Office (.xlsx Workbook Creator w/ Read-Back Verify)</h3>
        <div className="form-row">
          <input value={officeFile} onChange={(e) => setOfficeFile(e.target.value)} placeholder="File name (without .xlsx)" />
          <button
            type="button"
            className="btn-secondary"
            onClick={() =>
              void api
                .createOfficeTable({
                  fileName: officeFile.trim() || 'zyp-table',
                  sheetName: 'Summary',
                  headers: ['Item', 'Amount'],
                  rows: [
                    ['Solar Panel', 15000],
                    ['Inverter', 8000],
                    ['Total', { value: 23000, formula: '=SUM(B2:B3)' }],
                  ],
                })
                .then(setOfficeRes)
            }
          >
            Create Sample Excel Table
          </button>
        </div>
        {officeRes && (
          <div className="card-subtle">
            <strong>{officeRes.message}</strong>
            <div className="muted small">File: <code>{officeRes.outputPath}</code></div>
          </div>
        )}
      </div>
    </section>
  );
}

export function NavigatorPanel({ api }: { api: ZypApi }): JSX.Element {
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

export function CoderPanel({ api }: { api: ZypApi }): JSX.Element {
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

type LearningSnap = {
  sites: Array<{ id: string; name: string; trust: string; requiresLogin: boolean; verifiedPublic: boolean }>;
  habits: Array<{ id: string; triggerPhrase: string; preferredAction: string; evidenceCount: number; weight: number; status: string }>;
  feedbackCount: number;
};

export function LearningPanel({ api }: { api: ZypApi }): JSX.Element {
  const [snap, setSnap] = useState<LearningSnap | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAction, setEditAction] = useState('');
  const refresh = () => {
    void api.getLearningSnapshot().then(setSnap);
  };
  useEffect(refresh, [api]);

  return (
    <section className="card stack">
      <div className="row-between">
        <h3>Learned items</h3>
        <div className="btn-group">
          <button type="button" className="btn-ghost" onClick={refresh}>Refresh</button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => void api.resetLearning().then(refresh)}
          >
            Reset learned
          </button>
        </div>
      </div>
      {!snap ? (
        <p className="muted small">Loading…</p>
      ) : (
        <>
          <p className="muted small">
            Sites: {snap.sites.length} · Habits: {snap.habits.length} · Feedback notes: {snap.feedbackCount}
          </p>
          {snap.habits.length > 0 && (
            <ul className="simple-task-list">
              {snap.habits.map((h) => (
                <li key={h.id} className="row-between card-subtle small">
                  {editingId === h.id ? (
                    <div className="inline-form">
                      <span>{h.triggerPhrase} →</span>
                      <input value={editAction} onChange={(e) => setEditAction(e.target.value)} />
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() =>
                          void api.updateHabit({ id: h.id, preferredAction: editAction }).then(() => {
                            setEditingId(null);
                            refresh();
                          })
                        }
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <span>
                      <strong>{h.triggerPhrase}</strong> → {h.preferredAction} ({h.status}, n={h.evidenceCount})
                    </span>
                  )}
                  <span className="btn-group">
                    {editingId !== h.id && (
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => {
                          setEditingId(h.id);
                          setEditAction(h.preferredAction);
                        }}
                      >
                        Edit
                      </button>
                    )}
                    <button type="button" className="btn-ghost" onClick={() => void api.deleteHabit(h.id).then(refresh)}>
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="muted small">
            Site cards:{' '}
            {snap.sites
              .map((s) => `${s.name} (${s.trust}${s.verifiedPublic ? ', public ok' : ', unverified'})`)
              .join(' · ')}
          </div>
        </>
      )}
    </section>
  );
}

export function AwarenessPanel({ api }: { api: ZypApi }): JSX.Element {
  const [status, setStatus] = useState<AwarenessStatusView | null>(null);
  const [showSent, setShowSent] = useState(false);
  const [exclApps, setExclApps] = useState('');
  const [exclSites, setExclSites] = useState('');

  const refresh = () => {
    void api.getAwarenessStatus().then(setStatus);
    void api.getConfig().then((cfg) => {
      setExclApps((cfg.awareness?.excludedApps ?? []).join(', '));
      setExclSites((cfg.awareness?.excludedDomains ?? []).join(', '));
    });
  };
  useEffect(refresh, [api]);

  const updateAwareness = async (patch: Record<string, unknown>) => {
    const cfg = await api.getConfig();
    await api.updateConfig({ awareness: { ...cfg.awareness, ...patch } });
    refresh();
  };

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h3>Awareness</h3>
          <p className="muted small">
            Off by default. Zero timer screenshots. Sensitive windows are never read or sent.
          </p>
        </div>
        <label className="switch-label">
          <input
            type="checkbox"
            checked={Boolean(status?.enabled)}
            onChange={(e) => void api.setAwarenessEnabled(e.target.checked).then(setStatus)}
          />
          <span>{status?.enabled ? 'On' : 'Off'}</span>
        </label>
      </div>

      {status && (
        <>
          <div className="field-row">
            <label htmlFor="speak-up-select">Speak up</label>
            <select
              id="speak-up-select"
              value={status.speakUpLevel}
              onChange={(e) => void updateAwareness({ speakUpLevel: e.target.value })}
            >
              <option value="off">Off</option>
              <option value="important">Important only</option>
              <option value="helpful">Helpful</option>
            </select>
          </div>
          <div className="field-row">
            <span>Watch clipboard</span>
            <input
              type="checkbox"
              aria-label="Watch clipboard"
              checked={status.watchClipboard}
              onChange={(e) => void updateAwareness({ watchClipboard: e.target.checked })}
            />
          </div>
          <div className="inline-form">
            <input
              type="text"
              placeholder="Excluded apps (comma-separated)"
              value={exclApps}
              onChange={(e) => setExclApps(e.target.value)}
            />
            <input
              type="text"
              placeholder="Excluded sites (comma-separated)"
              value={exclSites}
              onChange={(e) => setExclSites(e.target.value)}
            />
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                void updateAwareness({
                  excludedApps: exclApps.split(',').map((s) => s.trim()).filter(Boolean),
                  excludedDomains: exclSites.split(',').map((s) => s.trim()).filter(Boolean),
                })
              }
            >
              Save
            </button>
          </div>
          <p className="muted small">
            Status:{' '}
            {status.pausedByBackoff
              ? `Paused (${status.backoffReason})`
              : status.isExcluded
                ? `Excluded (${status.excludeReason})`
                : status.enabled
                  ? `Watching (${status.activeApp || 'waiting'})`
                  : 'Off'}{' '}
            · Proactive tokens: {status.proactiveTokensToday}/{status.dailyProactiveTokenCap} ·
            Event model calls: {status.modelCallsFromEvents}
          </p>
          {status.watchers.filter((w) => w.status === 'watching').length > 0 && (
            <ul className="simple-task-list">
              {status.watchers
                .filter((w) => w.status === 'watching')
                .map((w) => (
                  <li key={w.id} className="row-between card-subtle small">
                    <span>
                      <strong>{w.label}</strong> ({w.conditionKind})
                    </span>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => void api.cancelWatcher(w.id).then(refresh)}
                    >
                      Cancel
                    </button>
                  </li>
                ))}
            </ul>
          )}
          <div className="row-between">
            <button type="button" className="btn-ghost" onClick={() => setShowSent((s) => !s)}>
              {showSent
                ? 'Hide what was sent'
                : `What did you see/send? (${status.sentToProvider.length})`}
            </button>
            {showSent && status.sentToProvider.length > 0 && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void api.clearAwarenessSentLog().then(refresh)}
              >
                Clear
              </button>
            )}
          </div>
          {showSent && (
            status.sentToProvider.length === 0 ? (
              <p className="muted small">Nothing sent to any provider yet.</p>
            ) : (
              <ul className="simple-task-list">
                {status.sentToProvider.slice(0, 10).map((s) => (
                  <li key={s.id} className="card-subtle small">
                    <strong>{s.reason}</strong> · {s.app} · {s.charsSent} chars
                    {s.includedImage ? ' + image' : ' (text only)'}
                    <div className="muted">{s.preview}</div>
                  </li>
                ))}
              </ul>
            )
          )}
        </>
      )}
    </section>
  );
}
