# Saathi Progress Log

- 2026-12-20: Initialized `.agent/` state files, git repo, and PLAN.md. Environment: Windows, Node v24.16.0, npm 12.2.1, git 2.55.0.windows.5.
- 2026-12-20: Verified current official Groq & Gemini model seeds via live web search before writing config/seed lists.
- 2026-12-20: Completed M0–M7 implementation:
  - M0: Electron + TS (strict) + React + Vite + Vitest + ESLint + Prettier, typed IPC (`src/shared/ipc.ts`), atomic zod `ConfigStore` with corrupt recovery, `SecretStore` (`safeStorage` + env fallback), redacting Pino logger with ring buffer, `.env.example`, `scripts/doctor.ts`, `scripts/audit-secrets.mjs`.
  - M1: `ModelRegistry` with capability inference, disk cache TTL, custom user models, deprecation tracking; adapters for `mock`, `openai-compat`, `groq` (with Whisper STT & 429 `retry-after`), `gemini` (vision + function calling + STT), `openrouter`, and `ollama`.
  - M2: `ProviderRouter` with ordered fallback chains, retry/backoff/jitter, `retry-after`, `CircuitBreaker`, 404 model deprecation, 401/403 auth disable, malformed tool call repair prompt, two-stage vision+tools planning, and attempt log ring buffer.
  - M3: ReAct `AgentLoop` + `AgentSessionManager` + `SessionAbortController` (<500 ms abort), step/wall-time/token budgets, 3x loop detection, screenshot hash verification + re-plan, `classifyRisk` (hands-free risky confirmations, password-field hard block, whitelist), Hinglish/Hindi/English prompt builder, and prompt-injection warning detection.
  - M4: `RealDesktopDriver` (Windows PowerShell/user32/UIAutomation + macOS osascript), DPI/multi-monitor coordinate math, quadratic Bezier curved pointer motion, screenshot downscaling, app alias resolver, safe URL validator, and manual `scripts/smoke-notepad.ts`.
  - M5: `EnergyVad` (speech start/end/barge-in), `SttService` (router + typed fallback), `WakeEngineChain` (Vosk → PTT → Typed), and `TtsService` (provider + OS-native fallback).
  - M6: React `Dashboard` (Home, Connections, Fallback Chains, Voice, Safety, Logs, Settings), `FloatingBar` (`Ctrl+Space`), `ErrorBoundary`, dark/light theme, browser preview fallback, system tray, and global hotkeys in `src/main/index.ts`.
  - M7: Offline/zero-key mode, config migration hook, secrets audit script (`audit:secrets` passed clean), log redaction tests.
  - M8.2: `README.md`, `docs/ARCHITECTURE.md`, `docs/PROVIDERS.md`, `docs/MANUAL_QA.md`, `CHANGELOG.md`, `.github/workflows/ci.yml`.
- 2026-12-20: Ran `npm run verify` — fixed 3 real bugs caught by tests (`validateSafeUrl` scheme check, `MockAdapter` reading first user message instead of verification message, `MockDesktopDriver` hash excluding pointer position).
- 2026-12-20: `npm run verify` PASSED: typecheck OK, ESLint 0 warnings, 12/12 test files (74/74 tests) passed, Vite renderer + tsc main build succeeded.
- 2026-12-20: `npm run audit:secrets` PASSED (no hardcoded key patterns). `npm run doctor` PASSED (all checks OK). `npm run test:live` skipped cleanly (2 skipped, 0 failed).
- 2026-12-20: Running `npm run package:win` for M8.1 final check.
- 2026-12-20: Fixed "Refresh models" bug on Connections page:
  - Root causes: (1) No pagination in `listModels()` (Gemini defaulted to `pageSize=50` and ignored `nextPageToken`; OpenRouter/Groq/OpenAI-compat/Ollama ignored pagination cursors/links); (2) `GeminiAdapter` silently dropped models without `generateContent` (and matched `bidigeneratecontent` via substring); (3) `inferCapabilitiesFromModelId()` guessed tags instead of returning `['untagged']` for unknown models; (4) `src/main/index.ts` swallowed `listModels` errors with `.catch(() => undefined)` and wrote nothing to `router.attemptLog`; (5) `PROVIDER_ADD_CUSTOM_MODEL` deduped only by `id` instead of `(providerId, id)`, and UI had no per-provider progress/error rows or "Show all" toggle.
  - Changes: added `src/main/providers/pagination.ts` & `src/main/providers/refresh.ts`; updated `types.ts`, `schemas.ts`, `ipc.ts`, `preload/index.ts`, `openaiCompat.ts`, `openrouter.ts`, `gemini.ts`, `ollama.ts`, `registry.ts`, `router.ts`, `index.ts`, `apiFallback.ts`, `Dashboard.tsx`, `styles.css`.
  - Regression tests: added `test/unit/modelDiscovery.test.ts` (7 tests) and expanded `test/ui/dashboard.test.tsx`.
  - Verified: `npm run verify` passed (typecheck + ESLint 0 warnings + 13/13 test files, 82/82 tests + build).
- 2026-12-20: Fixed missing Electron preload bridge (`window.saathi` undefined -> silent preview mode):
  - Reproduced in Electron 35.0.0: `PRELOAD_ERROR: Error: module not found: ../shared/ipc` at `preloadRequire (node:electron/js2c/sandbox_bundle)`. Cause: `BrowserWindow` uses `sandbox: true`, which forbids relative `require("../shared/ipc")` emitted by `tsc`.
  - Root-cause fix: added `scripts/build-preload.mjs` using `esbuild` to bundle `src/preload/index.ts` into a self-contained sandbox-safe CJS file (`dist-electron/preload/index.js`, 4.0kb), keeping `sandbox: true`, `contextIsolation: true`, and `nodeIntegration: false`. Updated `build:main` and `verify` order (`build` before `test`).
  - Removed silent preview fallback inside Electron: `App.tsx` checks `navigator.userAgent.includes('Electron/')` and shows a blocking red error screen (`role="alert"`) if `window.saathi` is missing. Outside Electron, mounts fallback labeled `"BROWSER PREVIEW - NOT CONNECTED"`.
  - Added `src/main/config/env.ts` (`loadDotEnv()` without logging secrets) so `.env` keys work in `npm start`.
  - Added `app:ping` IPC channel, `preload-error`/`console-message` diagnostics, and main→renderer startup self-test logging `[SELF-TEST] PASS/FAIL`.
  - Regression tests: added `test/unit/preloadBuild.test.ts` (exists + exposes `saathi` + no relative `require()`) and `test/ui/bridgeGuard.test.tsx` (3 tests).
  - Verified: `npm run verify` PASS (typecheck + ESLint 0 warnings + build + 15/15 test files, 87/87 tests). Live Electron run printed `[SELF-TEST][dashboard] PASS — preload bridge active (Electron 35.0.0)`. Live `GroqAdapter.health()` with `loadDotEnv()` returned `{"ok":true,"providerId":"groq","latencyMs":492,"message":"Connected"}`.
- 2026-12-20: Published public GitHub repository `https://github.com/EthicalMaster/saathi`:
  - Verified `README.md` against `package.json`/code, added CI badge for `.github/workflows/ci.yml`, added `package:win:unsigned` row, created MIT `LICENSE` (`Copyright (c) 2026 EthicalMaster`). No Jiwa code was copied so `THIRD_PARTY_NOTICES.md` is not required.
  - Hardened `.gitignore` (`secrets.enc.json`, `*.corrupt.*.bak`, `user-data/`), verified `.env` ignored via `git check-ignore .env`.
  - Audited secrets (`npm run audit:secrets` clean + `git grep` found zero real keys).
  - Committed `80c1179` (`feat: initial release of Saathi voice desktop agent`) on `main`, created public repo via `gh repo create saathi --public --source=. --remote=origin --push`, and added topics (`voice-assistant`, `electron`, `ai-agent`, `groq`, `gemini`, `hinglish`, `desktop-automation`).
  - Verified `git remote -v` (`origin https://github.com/EthicalMaster/saathi.git`), clean `git status`, `git log`, and `README.md` present on GitHub.
- 2026-12-20: Real-Path Pass (T1–T9 + Final Audit):
  - T1: Removed `mock` from real default chains (`config/providers.default.json`), added `allowMockProvider: false` and `hasRealProviderKey` guard in `ProviderRouter.getChain()` so real key failures throw real errors instead of fake `"Done (Mock mode)"`. Task cards show `providerId`, `modelId`, `driverMode`, `steps`, `verdict`. Added `test/unit/noSilentMock.test.ts`.
  - T2: Added dynamic `getDriver()` in `AgentSessionManager`/`AgentLoop` + Mock | Real switch on Home, Settings, and visible pill in Floating Bar, with one-time confirmation (`realDesktopConfirmed`). Changed default `safety.mode` to `ask-for-risky`.
  - T3: Enhanced `RealDesktopDriver` with Windows UI Automation `listUiElements()`, `click({ target })` UIA lookup, and `Get-StartApps` / `shell:AppsFolder` Start-menu fallback. Added `scripts/smoke-real.ts` (`npm run smoke:real`).
  - T4: Increased default `budgets.maxSteps` to `25`, added UIA / optional Set-of-Marks grounding in `AgentLoop`, step history log (last 20 steps), and fixed `MockAdapter` regex for grounding newlines.
  - T5: Added `src/main/providers/probe.ts` (`probeProviderCapabilities`: top 3/provider/cap, global cap 20, stops provider on 429; `buildAutoChains`: Groq → Gemini → OpenRouter → Ollama, no mock), wired to Connections **Probe Top Models** and **Auto-configure chains** buttons. Added `test/unit/probeAndChains.test.ts`.
  - T6: Added `src/main/diagnostics.ts` (`buildRedactedDiagnostics`: version, OS/DPI/monitors, driverMode, attempts, last 20 steps, zero keys/screenshots) and **Copy diagnostics** button on Logs page.
  - T7: Expanded `test/fixtures/commands.json` to **32** fixtures (27 Hinglish), added **Test microphone (3s)** button on Voice page and Vosk download guidance.
  - T8: Added strict CSP via `src/main/security/csp.ts`, `index.html` meta tag, and Electron `session.defaultSession.webRequest.onHeadersReceived`. Added `docs/SECURITY_NOTES.md` and `test/unit/securityAndDiagnostics.test.ts`.
  - T9: Added `.github/workflows/release.yml` (unsigned NSIS + portable + zip on `v*` tag), expanded `docs/MANUAL_QA.md`.
  - Verified: `npm run verify` PASS (typecheck + ESLint 0 warnings + build + 18/18 test files, 95/95 tests). Live Electron run printed `[SELF-TEST][dashboard] PASS — preload bridge active (Electron 35.0.0)` with **ZERO** insecure-CSP warnings.
- 2026-12-20: Fast-Path Intent Router + Broadened Desktop Capabilities (4 atomic commits, each verified & pushed):
  - `86ba0e3`: Window & app management (`list_windows` with state/hwnd, `focus_window`, graceful `close_window`/`close_app` via `WM_CLOSE` with unsaved-dialog stop, confirmation-gated `force_close`, `minimize`/`maximize`/`restore`/`snap_window`/`show_desktop`/`switch_window`/`list_running_apps`) + open-windows list in every `AgentLoop` observation.
  - `90b4bed`: Browser control (`new_tab`, `close_tab`, `next_tab`, `prev_tab`, `reload_tab`, `browser_back`, `browser_forward`, `focus_address_bar`, `web_search`, `youtube_search_play`) for Edge/Chrome via shortcuts + URL patterns.
  - `e8edc25`: System controls (`volume_up`/`down`/`set`/`mute`, `media_control`, `brightness_set` via WMI if supported, `open_settings` with `ms-settings:` allowlist, `open_folder` known folders, `set_timer` + `TimerManager`, `lock_screen`, `sleep_pc`).
  - Fast-path `IntentRouter` (`src/main/agent/intentRouter.ts`): EN/HI/Hinglish rule matching first, then optional cheap text-only LLM JSON classifier fallback; executes directly with zero screenshots; records `executionPath: 'fast' | 'vision'` and `intentName` on `TaskSummary` and task cards. Multi-step UI tasks fall through cleanly to the vision ReAct loop.
  - Verified: `npm run verify` PASS (strict `tsc`, ESLint `--max-warnings=0`, Vite + main + `esbuild` preload build, **22/22 test files, 152/152 tests**).





