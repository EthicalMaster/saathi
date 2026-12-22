# Saathi Phase 3 Plan (Stages 1 -> 7)

Status marks: `[ ]` todo, `[x]` done, `[~]` partial (human/GUI QA or deferred).

## STAGE 1: Wire the real path
- [x] 1.1 Create `docs/WIRING_MATRIX.md` auditing all Phase 2/3 features and wire everything MISSING
- [x] 1.2 Wire orchestrator in the real path (typed/spoken -> IntentRouter -> Understand -> profile -> AgentRuntime -> executor); enrich TaskSummary/task cards; IPC-level integration test per profile
- [x] 1.3 Dashboard pages: Capabilities (toggles), Quota, Routines, Workspaces, Memory (off by default), Agents, Tasks (journal)
- [x] 1.4 Specialist panels: Research, Navigator (trust badge + preview table + confirm, never auto-submit), Coder (workspace, bug desc, diffs, one-click revert)

## STAGE 2: Code-writing reliability (highest priority fix)
- [x] 2.1 Auto-promote `type` (newline, >80 chars, non-ASCII, leading whitespace) to clipboard paste (save/restore clipboard)
- [x] 2.2 Idempotent writes (Ctrl+A + Ctrl+V replace, never append) + intended buffer tracked
- [x] 2.3 Read-back verification (Ctrl+A, Ctrl+C, normalize, hash+diff, retry replace once, then file fallback)
- [x] 2.4 File fallback into approved scratch folder (`Documents\Saathi\scratch\`) + open with app + re-verify
- [x] 2.5 Text-domain code generation + syntax validation (`py_compile` / `node --check` / `tsc --noEmit`) before pasting
- [x] 2.6 Run-and-fix loop inside target app (max 5 iters)
- [x] 2.7 App playbooks (`config/playbooks/*.md` <=60 lines: idle, notepad, vscode, notepadpp, word + template/docs)
- [x] 2.8 Escape before paste in code editors + active window title guard immediately before every paste
- [x] 2.9 Regression tests (auto-indenting mock editor + autocomplete popup, staircase bug reproduction vs paste exact match, retry idempotence, mangled-paste fallback, wrong-window guard), fixtures (tic-tac-toe, calculator CLI, to-do PY/JS), `smoke:real` IDLE scenario

## STAGE 3: Understanding the request (intelligence)
- [x] 3.1 Understand stage producing validated Task Spec
- [x] 3.2 Short session context for Hinglish follow-ups
- [x] 3.3 Ambiguity policy: high ambiguity asks ONE short question (2-3 options); otherwise show assumptions
- [x] 3.4 Decomposition into checkpoints & definition of done
- [x] 3.5 Routing rule: code write/fix/run in named app -> Coder profile (UI mode)
- [x] 3.6 Eval harness (`test/fixtures/understand.json` 64 utterances: **100.0% profile routing, 98.4% target_app, 98.4% language**; `npm run eval:understand`; `docs/EVAL_NOTES.md`)

## STAGE 4: Voice mode (auto, hands-free) and Stop controls
- [x] 4.1 Voice modes selectable on Voice page & widget: Push-to-talk, Wake word, Auto
- [x] 4.2 Auto mode utilities: ignore <0.4s, Whisper hallucination filter, 20s idle standby
- [x] 4.3 Echo protection (mic gate while speaking + discard self-TTS echo; "ruko/stop/chup/band karo" barge-in)
- [x] 4.4 Prominent Stop button, mute-mic toggle, state orb, PTT hotkey, Esc kill switch, high-priority voice stop words
- [x] 4.5 Short speech replies (<=2 sentences), TTS speed control
- [x] 4.6 Quota-aware STT fallback chain
- [x] 4.7 Tests (hallucination filter, echo gate, voice state machine, Stop/voice-stop)

## STAGE 5: UI/UX overhaul
- [x] 5.1 Install & record stack in DECISIONS.md (`lucide-react`, `motion`, `sonner`, `@formkit/auto-animate`, `cmdk`, `@radix-ui/react-switch`; CSS design tokens; **162.88 KB gzipped** vs 350 KB budget)
- [x] 5.2 Design tokens (dark/light/auto, WCAG AA, prefers-reduced-motion + in-app Reduce motion setting, transform/opacity only)
- [x] 5.3 Floating widget redesign (~56px transparent frameless non-focusable orb, IPC drag, edge snap, per-monitor position memory, clamp, expand/collapse, animations, Stop/mute/mode controls)
- [x] 5.4 Compact animated Radix switches & segmented controls
- [x] 5.5 Dashboard overhaul (collapsible sidebar w/ layoutId active indicator, page transitions, auto-animate, toasts, Ctrl+K command palette, narrow-window responsiveness)
- [x] 5.6 Home mission control (shared live task timeline, voice state orb, onboarding strip, big Stop button)
- [~] 5.7 Quality gates (reduced-motion + orb UI tests automated; Playwright screenshot baselines in `media/`, axe-core a11y, and idle CPU measurement tracked `[~]` in `docs/MANUAL_QA.md`)

## STAGE 6: Remaining hardening
- [x] 6.1 Control reliability smoke tests (Notepad/Calculator/close_window/volume/YouTube/Playwright layer init)
- [x] 6.2 Electron repair check (`scripts/ensure-electron.mjs` + `prestart`), `doctor` Defender hints, README troubleshooting
- [x] 6.3 First-run onboarding checklist on Home
- [x] 6.4 Quota reality check (20-step simulated rate-limit task, zero 429 to user)
- [~] 6.5 Security notes updated in `docs/SECURITY_NOTES.md`, no release tag (`knip`/`depcheck` omitted to avoid extra dev deps)

## STAGE 7: Final Audit
- [x] 7.1 Fresh `npm ci`, `npm run ensure:electron`, `npm run verify` (35/35 files, 204/204 tests, 162.93 KB gz renderer), `npm run eval:understand` (100% routing / 98.4% app), `npm run test:live` (skipped cleanly), `npm run doctor`, `npm run audit:secrets`, `git ls-files .env` empty, README/docs updated, `.agent/DONE` recreated (human GUI/voice/`smoke:real`/screenshots tracked `[~]`)
