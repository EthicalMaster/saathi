# Saathi Phase 2 Plan (V -> A -> B -> C -> D -> E -> F -> G)

Status marks: `[ ]` todo, `[x]` done, `[~]` partial.

## PHASE V: Verify carry-over fixes
- [x] V1 Preload bridge self-test + strict CSP verified (no Electron security warning)
- [x] V2 No silent Mock + task card metadata + live Mock/Real switch + Ask-for-risky default
- [x] V3 Gemini tool-schema sanitizer (+ Groq/OpenRouter strict check) & forbidden-key contract test
- [x] V4 Seeds never live defaults; 404/deprecated re-discover + persist repaired chain + clear error summary
- [x] V5 First-run auto Refresh -> Probe (`vision+tools` combined tiny-image+tool probe) -> Auto-configure + Home **Run self-check** button

## PHASE A: Foundation
- [x] A1 Perception budget service (levels 0..3: text state, change diff, local OCR, cropped vision) + tokens/level on task card
- [x] A2 Quota scheduler (per provider+model RPM/TPM/RPD buckets, header learning, priority queue, pause/resume on exhaustion, Quota page)
- [x] A3 Reliable task journal (goal, DoD, plan, checkpoints, resume after crash/restart/quota pause, honest end report)
- [x] A4 Agent profiles (`config/agents/*.json`: operator, navigator, researcher, coder) + `AgentRuntime` + tool plugin registry (`src/main/tools/registry.ts`) + orchestrator + docs (`ADDING_A_CAPABILITY.md`, `AGENT_PROFILES.md`) + `.agent/BACKLOG.md`
- [~] A5 Capabilities page (UI tabs will be wired cleanly in consolidated Phase B/UI step)
- [x] A6 Compile-then-run executor (validated JSON plan schema, zero-token execution, patch on failure, approved-folder sandbox, watchers, no arbitrary code)
- [x] A7 Phase A tests & docs (perception no-change, quota limits & 429 storm pause/resume, journal crash resume, profile allowlist, zero-token plan + patch, invalid tool/path rejection, abort <500ms)

## PHASE B: Operator capabilities
- [x] B1 Tool plugins for Windows/apps, browser basics, system (confirm shutdown/restart/sign-out), text/clipboard (Unicode paste), sandboxed files (Recycle Bin delete), utilities (timer/say/calculate/ask_user/wait)
- [x] B2 RoutineStore (A6 plan format macros; UI tabs wired cleanly in Phase G/UI)
- [x] B3 Hinglish tests ("notepad band karo", "volume badhao", "chrome ka tab band karo", "youtube pe lofi chalao", "sab kuch minimize karo") + extended `smoke:real`

## PHASE C: Browser layer, Researcher, Navigator
- [x] C1 Shared browser layer (Playwright persistent Saathi profile, Edge default + Chrome fallback, DOM-first `read_page`, `translate_page`, `page_language`, tabs, clicks, fill, download)
- [x] C2 Researcher profile (multi-tab DOM search, de-dup, licensed image search Wikimedia/Unsplash/Pexels/Pixabay, `assets/`, `notes.md`, `sources.md`, real `.pptx` via `pptxgenjs`)
- [x] C3 Navigator profile (page summary/translate, procedure checklist, `.gov.in`/`.nic.in` trust check, form preview table, NEVER solve CAPTCHA/OTP/payment/store Aadhaar/PAN/passport/bank numbers) + local HTML form fixture tests + `docs/NAVIGATOR_SAFETY.md`

## PHASE D: Coder profile
- [x] D1 Approved workspace folders (Settings > Workspaces), git checkpoint before edit, diff view + one-click revert, allowlisted command runner, max 8 iterations, "fix error on my screen", editor paste mode + seeded-bug fixture tests

## PHASE E: Sikhao & dictation
- [x] E1 Sikhao teach-by-doing ("Saathi, seekho" -> record intent/control names, skip passwords -> "ho gaya" -> parameterised A6 plan in Routines + replay/self-heal)
- [x] E2 Hinglish dictation mode (hotkey -> Groq Whisper -> optional rewrite -> clipboard paste)

## PHASE F: Memory (lowest priority)
- [x] F1 Local-first text-only event-driven memory (expiry 90d, size cap, exclusions banking/incognito/gov logins, off by default, delete-everything, query tool, optional encrypted GDrive backup stub)

## PHASE G: Release, docs, Final Audit
- [x] G1 Packaging & release docs (`README.md`, `docs/ARCHITECTURE.md`, `docs/PROVIDERS.md`, `docs/MANUAL_QA.md`, `docs/SECURITY_NOTES.md`), `npm audit` triage, secrets audit
- [x] G2 Final Audit (fresh `npm ci`, `npm run verify` 29/29 & 184/184, `test:live` skipped cleanly, simulated 429 storm, crash resume, allowlist enforcement, Navigator hard rules, log/diagnostics redaction) + recreate `.agent/DONE` (human-only `smoke:real`/GUI/mic checks tracked `[~]` in `docs/MANUAL_QA.md` and `.agent/NEEDS_USER.md`)
