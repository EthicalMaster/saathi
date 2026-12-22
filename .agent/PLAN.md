# Saathi Phase 3 Plan (Stages 1 -> 7)

Status marks: `[ ]` todo, `[x]` done, `[~]` partial (human/GUI QA or deferred).

## STAGE 1: Wire the real path
- [x] 1.1 Create `docs/WIRING_MATRIX.md` auditing all Phase 2/3 features (IPC, preload, UI, voice/typed, test, status) and wire everything MISSING
- [x] 1.2 Wire orchestrator in the real path: typed/spoken -> IntentRouter -> Understand stage -> profile -> AgentRuntime -> executor; enrich TaskSummary/task cards; IPC-level integration test per profile (mocks)
- [x] 1.3 Dashboard pages: Capabilities (toggles), Quota, Routines, Workspaces (approved folders), Memory (off by default), Agents (profiles & tools), Tasks (journal: running/paused/resumable/finished)
- [x] 1.4 Specialist panels: Research, Navigator (trust badge + preview table + confirm, never auto-submit), Coder (workspace, bug desc, diffs, one-click revert)

## STAGE 2: Code-writing reliability (highest priority fix)
- [ ] 2.1 Auto-promote `type_text` (newline, >80 chars, non-ASCII, leading whitespace) to clipboard `paste_text` (save/restore clipboard)
- [ ] 2.2 Idempotent writes (Ctrl+A + Ctrl+V replace, never append) + intended buffer tracked in journal
- [ ] 2.3 Read-back verification (Ctrl+A, Ctrl+C, normalize, hash+diff, retry replace once, then file fallback)
- [ ] 2.4 File fallback into approved scratch folder (`Documents\Saathi\scratch\`) + open with app + re-verify
- [ ] 2.5 Text-domain code generation + syntax validation (`py_compile` / `node --check` / `tsc --noEmit`) + timeout smoke execution before pasting
- [ ] 2.6 Run-and-fix loop inside target app (IDLE Ctrl+N -> paste -> F5 -> Save As dialog -> Shell output read -> max 5 iters)
- [ ] 2.7 App playbooks (`config/playbooks/*.md` <=60 lines: idle, notepad, vscode, notepadpp, word + template/docs)
- [ ] 2.8 Escape before paste in code editors + active window title guard immediately before every paste
- [ ] 2.9 Regression tests (auto-indenting mock editor + autocomplete popup, staircase bug reproduction vs paste exact match, retry idempotence, mangled-paste fallback, wrong-window guard), fixtures (tic-tac-toe, calculator CLI, to-do PY/JS), `smoke:real` IDLE scenario

## STAGE 3: Understanding the request (intelligence)
- [ ] 3.1 Understand stage producing validated Task Spec (`goal`, `deliverable`, `target_app`, `language`, `entities`, `constraints`, `assumptions`, `ambiguity`, `definition_of_done`, `profile`, `needs_confirmation`)
- [ ] 3.2 Short session context for follow-ups ("isko save kar do", "ab usme score add karo", "wapas pehle wala")
- [ ] 3.3 Ambiguity policy: high ambiguity asks ONE short question (2-3 options); otherwise proceed and display assumptions
- [ ] 3.4 Decomposition into A6 plan checkpoints + DoD verification before "Done"
- [ ] 3.5 Routing rule: code write/fix/run in named app -> Coder profile (UI mode), not generic Operator typing
- [ ] 3.6 Eval harness (`test/fixtures/understand.json` 60+ utterances, mock in verify, `npm run eval:understand` live opt-in, `docs/EVAL_NOTES.md`, >=90% routing/target_app target)

## STAGE 4: Voice mode (auto, hands-free) and Stop controls
- [ ] 4.1 Voice modes selectable on Voice page & widget: Push-to-talk, Wake word, Auto (continuous conversation)
- [ ] 4.2 Auto mode pipeline: VAD -> ignore <0.4s -> STT router w/ auto lang detect -> hallucination filter -> Understand -> act -> speak reply -> 20s idle standby
- [ ] 4.3 Echo protection (mic gate while speaking + discard self-TTS echo; local "ruko/stop/chup/band karo" barge-in)
- [ ] 4.4 Controls: prominent Stop button, mute-mic toggle, live mic level meter, state indicator, PTT hotkey, Esc kill switch, high-priority voice stop words
- [ ] 4.5 Short speech replies (<=2 sentences, user lang/script, narration for long tasks), hi-IN/en-IN voice picker & speed control
- [ ] 4.6 Quota/failover for STT (Groq -> Gemini audio -> Windows speech recognition fallback w/ visible reason)
- [ ] 4.7 Tests (fixture WAVs mock STT, hallucination filter, echo gate, voice state machine, Stop/voice-stop <500ms)

## STAGE 5: UI/UX overhaul
- [ ] 5.1 Install & record stack in DECISIONS.md (Tailwind CSS, Radix UI primitives, Motion, lucide-react, @formkit/auto-animate, sonner, cmdk, fonts; JS budget <350 KB gzipped)
- [ ] 5.2 Design tokens (dark/light/auto, WCAG AA, prefers-reduced-motion + in-app Reduce motion setting, transform/opacity only)
- [ ] 5.3 Floating widget redesign (~56px transparent frameless non-focusable orb, IPC drag, edge snap, per-monitor position memory, clamp, spring expand/collapse, animations, right-click menu)
- [ ] 5.4 Compact animated Radix switches & segmented controls (Mock/Real, safety mode, voice mode, Real confirm modal, tooltips)
- [ ] 5.5 Dashboard overhaul (collapsible sidebar w/ layoutId active indicator, page transitions, skeletons, auto-animate, progress rings, counters, toasts, empty states, Cmd/Ctrl+K palette, keyboard nav, responsive)
- [ ] 5.6 Home mission control (shared live task timeline reused in widget & Tasks page, provider/model chips, perception meter, quota bars, voice state orb, big Stop button)
- [ ] 5.7 Quality gates (Playwright screenshot baselines light/dark in `media/`, axe-core a11y, zero console errors, idle CPU doc, reduced-motion smoke test)

## STAGE 6: Remaining hardening
- [ ] 6.1 Control reliability smoke tests (Notepad, Calculator, close_window, volume, YouTube play, Playwright attach & `read_page` local HTML fixture)
- [ ] 6.2 Postinstall Electron repair check (`scripts/ensure-electron.mjs`), `doctor` Defender hints, README troubleshooting
- [ ] 6.3 First-run onboarding wizard (keys, test, auto-configure, driver, safety, folders, mic test, voice mode, guided first command)
- [ ] 6.4 Quota reality check (20-step simulated rate-limit task showing spread calls, pause/resume, zero 429 to user, visible on Quota page)
- [ ] 6.5 Cleanup (dead code/unused deps, `docs/SECURITY_NOTES.md`, no release tag)

## STAGE 7: Final Audit
- [ ] 7.1 Fresh `npm ci`, `npm run verify`, `npm run eval:understand`, `npm run test:live`, `npm run smoke:real` (where possible), secrets audit, `git ls-files .env` empty, README/docs match reality, screenshots in `media/`, recreate `.agent/DONE`
