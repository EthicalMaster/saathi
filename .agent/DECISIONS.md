# Architecture & Engineering Decisions

## D001: Build tooling — `electron-vite` vs manual Vite + tsc
- **Decision**: Use `vite` for the React renderer and `tsc` / `esbuild` (or `electron-vite`) — specifically **`electron-vite`** or pure **`vite` + `tsc`**. Let's use **pure `vite` (renderer) + `tsc` (main & preload)** or **`esbuild`** so we avoid extra version coupling between Electron, Vite 6+, and Node 24. Actually `electron-vite` is very nice and standard, or `vite` + `esbuild` is ultra-fast and never breaks on Vite major bumps. We'll use `vite` (renderer) + `tsup`/`tsc` (or `esbuild` via simple build script `scripts/build.mjs` / `tsc -p tsconfig.main.json`) to produce reliable CommonJS for Electron main/preload and ESM bundle for renderer.
- **Alternatives**: `electron-vite`, `electron-forge`.
- **Why**: Direct `tsc` + `vite` gives zero hidden magic, clean strict typechecking, reliable Windows packaging with `electron-builder`, and works cleanly with Vitest and Node 24.

## D002: Native desktop input — PowerShell/Win32 helper & macOS AppleScript behind `DesktopDriver`
- **Decision**: Implement `RealDriver` using a clean platform abstraction (`Win32Driver` using Electron `desktopCapturer` for screenshots and a lightweight PowerShell/.NET `user32.dll` + UIAutomation helper for mouse/keyboard/window listing, `MacDriver` using `osascript`/CoreGraphics, and `StubDriver` for Linux/fallback). No flaky native C++ addons required at install time.
- **Alternatives**: `@nut-tree-fork/nut-js`, `robotjs`.
- **Why**: `robotjs` and native addons frequently fail to rebuild under Node 24 / Electron ABI on Windows without MSVC build tools. The PowerShell/Win32 `user32.dll` helper works out of the box on Windows 10/11 with zero native compilation, supports DPI awareness, smooth curved mouse moves, key combos, window enumeration, and password-field inspection via UI Automation. We still design the driver interface so a native addon can be plugged in optionally later.

## D003: Structured logging — lightweight custom Pino-compatible logger or `pino`
- **Decision**: Use `pino` for structured logging with a redaction transform and ring-buffer stream for the UI Logs page, avoiding complex worker transports (`pino-pretty`) in the packaged Electron binary.
- **Alternatives**: `winston`, custom `console` wrapper.
- **Why**: `pino` is fast, widely used, supports built-in `redact` paths, and integrates cleanly with a custom writable destination stream.

## D004: Wake word — interface with offline Vosk hook, energy-VAD/PTT, and typed fallback
- **Decision**: Define `WakeEngine` interface with ordered chain: `vosk` (dynamically loads `vosk` if installed and model directory exists), `ptt` (Electron globalShortcut `Ctrl+Alt+Space`), and `typed` (floating bar `Ctrl+Space`).
- **Alternatives**: Hard-depending on native `vosk` or Porcupine SDK.
- **Why**: Porcupine requires an API key; native `vosk` binaries often fail to install on Windows/Node 24 without prebuilts. The graceful chain guarantees zero crashes while supporting full offline Vosk wake spotting when the user installs the model.

## D005: Reference repo `jiwa`
- **Decision**: Pure clean-room implementation inspired by the product description. No code copied from `AryaBandhu/jiwa`.
- **Alternatives**: Cloning into `/reference`.
- **Why**: Cleaner architecture tailored specifically for multi-provider router + fallback chains + safety rails.

## D006: Never silently fall back to Mock provider when real keys exist
- **Decision**: Add `hasRealProviderKey` / `allowMockProvider` check to `ProviderRouter.getChain()`. Whenever at least one real provider is configured (and `allowMockProvider` is not explicitly enabled), `mock` entries are stripped from runtime chains so failures surface real errors rather than fake `"Done (Mock mode)"`.
- **Alternatives**: Leaving `mock` at the tail of default chains.
- **Why**: Silent mock fallback hid real provider errors from the user and broke trust in task completion status.

## D007: Dynamic desktop driver switching with one-time confirmation
- **Decision**: Pass `getDriver: () => DesktopDriver` into `AgentSessionManager`/`AgentLoop` so switching Mock ↔ Real takes effect immediately without restarting Electron. Track `realDesktopConfirmed: boolean` in config (default `false`); `useMockDesktop` defaults to `true` and `safety.mode` defaults to `ask-for-risky`.
- **Alternatives**: Requiring app restart to switch drivers.
- **Why**: Better UX and guarantees the floating bar/Home/Settings always agree on the active driver.

## D008: Strict CSP via both Electron session headers and `index.html` meta tag
- **Decision**: Set CSP both in `session.defaultSession.webRequest.onHeadersReceived` and via `<meta http-equiv="Content-Security-Policy">` in `index.html` (no `unsafe-eval`, no remote scripts, `connect-src 'self'` + configured provider API origins).
- **Alternatives**: Header only or meta tag only.
- **Why**: Eliminates Electron's insecure-CSP warning in both dev and packaged builds and provides defense-in-depth.

## D009: Phase 2 Minimal New Dependencies (`playwright-core`, `pptxgenjs`)
- **Decision**: Add `pptxgenjs` (pure JS, zero native builds) for generating real `.pptx` presentations in Researcher (C2) and `playwright-core` (reuses system-installed Edge/Chrome channel without bundling a 300MB Chromium download!) for the shared persistent Saathi browser profile in Phase C1.
- **Alternatives**: Full `playwright` (bundles extra browsers), hand-rolling OOXML zip archives.
- **Why**: Measured reason — Edge/Chrome are already present on Windows/macOS; `playwright-core` keeps install lightweight while giving full DOM/accessibility control; `pptxgenjs` is the smallest reliable MIT library for real `.pptx` files with speaker notes and embedded images.

## D010: Stay in Node/PowerShell without Python sidecar by default
- **Decision**: Do not bundle or require Python. Windows built-in `Windows.Media.Ocr` via PowerShell handles local cropped OCR (level 2 perception) with Hindi language pack support when installed, falling back gracefully if absent.
- **Alternatives**: Adding a Python sidecar (`pywinauto`, `OpenCV`, `RapidOCR`).
- **Why**: Keeps install footprint small and zero-dependency; tracked in `.agent/BACKLOG.md` if benchmarks ever justify a sidecar.

## D011: Agents are JSON config profiles (`config/agents/*.json`), never separate subclasses
- **Decision**: One shared `AgentRuntime` executes any profile (`operator`, `navigator`, `researcher`, `coder`) enforcing its `allowedTools`, `budgets`, `preferredModelTier`, `perceptionLevels`, and `riskOverrides`.
- **Alternatives**: Hardcoded agent subclasses per domain.
- **Why**: Minimal code, easy auditability of tool permissions, single runtime path for quota scheduling, journaling, and safety checks.

## D012: Phase 3 Stage 5 UI Stack (Lean Design Tokens + Motion + Radix + Icons + Palette)
- **Decision**: Install `lucide-react`, `motion` (`motion/react`), `sonner`, `@formkit/auto-animate`, `cmdk`, and `@radix-ui/react-switch`. Keep a single CSS design-tokens sheet (`src/renderer/styles.css`) supporting dark/light/auto themes, WCAG AA contrast, `prefers-reduced-motion`, and in-app `reduceMotion`.
- **Alternatives**: Full Tailwind v4 + PostCSS pipeline + Lottie runtime.
- **Why**: Keeps build config minimal, stays well under the 350 KB gzipped renderer JS budget, avoids heavy Lottie JSON runtimes, and ships smooth transform/opacity animations, accessible Radix switches, `Ctrl+K` command palette, auto-animated lists, and toasts with zero CSS config churn.

## D013: Idempotent Clipboard Paste + App Playbooks + Understand Rules Pre-Pass
- **Decision**: Auto-promote any `type` containing `\n`, `>80` chars, non-ASCII, or leading whitespace to save-clipboard -> `Escape` (code editors) -> `Ctrl+A` -> `Ctrl+V` -> restore-clipboard -> read-back hash verify -> single retry -> approved scratch-file fallback (`src/main/coder/bufferWriter.ts`). Load `config/playbooks/*.md` only when active window title matches. Run fast deterministic `understandByRules` before optional LLM TaskSpec call.
- **Why**: Eliminates the real IDLE tic-tac-toe staircase/duplication/truncation bug and achieves 100% profile routing / 98.4% target_app on the 64-case multilingual eval with zero wasted tokens.



## Phase 5 Decisions (2026-12-23)

- **D013 — Offline Neural TTS Evaluation (Kokoro vs Piper)**: Evaluated `kokoro-js` (Kokoro-82M) vs Piper. Kokoro-82M uses Apache 2.0 (fully commercially safe), supports native English + Hindi v1.0, and runs inside Node/Electron WASM (`~80–300 MB` quantized). Piper's binary is MIT, faster on low-spec CPUs, but many official voice packs carry non-commercial licenses. Decision: use **Gemini TTS** as primary cloud speech engine (live-probed model, style instruction + disk cache), **Kokoro (`kokoro-js`)** as documented optional offline neural pack (do not bloat `node_modules` unprompted), and **Windows Indian voices** (`hi-IN` Hemant/Kalpana with Hinglish→Devanagari speech conversion, `en-IN` Heera/Ravi) strictly as last resort — never `en-GB`/`en-US` while any Indian voice exists.
- **D014 — Single Minimal Design System & Accent Hue**: Replaced the competing saffron/magenta/indigo dashboard chrome with **one calm accent hue: Indigo (`#5b6cf9` dark / `#4f46e5` light)** inspired by Linear/Raycast restraint. Indigo gives crisp `>=4.5:1` contrast with white on primary controls, stays distinct from muted semantic green/amber/red status dots, and avoids visual fatigue. Gradient is reserved strictly for the 48px floating orb. Default theme = `auto` (skins: `aurora`, `paper`, `midnight` share identical layout/geometry/tokens).
- **D015 — Single Hidden Audio Host Renderer**: Moved all microphone capture, VAD, 3s noise-floor calibration, level metering, STT upload, Web Audio TTS playback, AnalyserNode RMS verification, and WAV capture into a single hidden `#audio-host` renderer window owned by main process. Both the 48px floating orb and the Dashboard are thin IPC controllers so orb voice works identically even when the Dashboard is closed.
- **D016 — Fixed DIP Widget Geometry (Anti-DPI-Drift)**: Never read back `getSize()` on Windows transparent frameless windows. All widget dimensions are constants (`ORB: 48×48`, `BAR: 380×56`, `DRAWER_MAX: 380×220`). Every move, snap, expand, collapse, and `display-metrics-changed` call passes explicit integer `{ x, y, width, height }` to `setBounds` and locks `setMinimumSize`/`setMaximumSize`.
- **D017 — Simple Mode 5-Item Navigation**: Default sidebar shows 5 labeled items (`Home`, `Activity`, `Voice`, `Connections`, `Settings`). Capabilities, Agents, Routines, Workspaces, Memory, Quota, Logs, Research, Navigator, and Coder remain fully wired as tabs inside those 5 pages or behind `Show details` / `Settings -> Advanced mode`.

- **Mockup Pick (Stage 4.1)**: Chose `docs/design/mockup-a.html` (minimal calm left sidebar with 5 labeled items: `Home`, `Activity`, `Voice`, `Connections`, `Settings`) over `mockup-b.html` (top-nav spotlight) because a 208px labeled left sidebar cleanly accommodates secondary tabs / `Show details` / `Advanced` mode without wrapping at 1100px width, matches Linear/Raycast clarity, and keeps Home centered and uncluttered within `1100×720`.

## Phase 6 Decisions (2026-12-25)

- **D018 — Single Human-Only Presentation Boundary (`presentUserMessage` / `presentFailure`)**: All error/abort/timeout/HTTP/provider text passes through one pure module (`src/main/services/presentation.ts`) before reaching TTS, floating widget, dashboard status, or task card summaries. Raw technical details go exclusively to internal structured logs (`AttemptLog` / `logger`). Internal cancels (`reason: 'preview' | 'race' | 'superseded'`) throw/return tagged silent cancels that never count as task failure or speak.
- **D019 — Task Checkpoint Continuation Across Model Failover**: Extend `AgentLoop` so transient/timeout/abort-by-deadline model failures retry on the next model in the chain (or preserve message history + `completedToolCount` checkpoint) without re-executing already-completed desktop actions. Notice in `loop.ts` that `gemini request aborted` came from `withTimeout` inside `GeminiAdapter` producing `ProviderError(kind: 'aborted')`, which `ProviderRouter.chat()` re-threw immediately (`if (err.kind === 'aborted') throw err;`) instead of treating **adapter timeout aborts** (`!req.signal?.aborted`) as retryable `timeout` and failing over! That single bug in `router.ts:306` directly caused all 4 `"gemini request aborted"` journal failures!
- **D020 — Zero-Dep Acoustic VAD (Energy + ZCR + Attack/Hang Frame Filter)**: Implement transient-rejecting VAD in `src/main/voice/vad.ts` combining RMS energy, zero-crossing rate (rejecting high-frequency keyboard clicks / broadband bursts), and minimum sustained voiced attack duration (e.g. >=120 ms continuous voice-like frames) before declaring speech. No new native dependency needed.
- **D021 — Local Intent Classifier Gate (`eval:classifier`)**: Train a tiny pure-TS multinomial Naive Bayes (`tool`/`chat`/`vision`) in `src/main/learning/intentClassifier.ts` using zero external ML deps, benchmarked against the current router on a held-out split. Only activate it if held-out accuracy strictly beats the current router (otherwise record benchmark results and keep current router active).
- **D022 — Verified Starter Site Cards (`config/sites/*.json`)**: Ship 13 starter JSON cards (excluding the college site, no IRCTC automated booking, no CAPTCHA/OTP/payments). Each card records verification date/status against live public pages via read-only fetch/check; behind-login sections explicitly marked `"verified": false, "requiresLogin": true`.
- **D023 — Safe `Saathi` -> `Zyp` Brand & `%APPDATA%` Migration**: Keep `BRAND` in `src/shared/brand.ts` as single source of truth (`name: 'Zyp'`, `legacyNames` referenced only inside `src/main/config/migrateLegacy.ts` + changelog/migration test). Migration copies `%APPDATA%\saathi` -> `%APPDATA%\zyp` idempotently, verifies JSON + encrypted secret decryption round-trip, and never deletes the legacy backup folder.

## Phase 7 Decisions (2026-12-25)

- **D024 — Extend `PerceptionService` for Active Screen Observation (RAM-only, Event-First)**: Add `RollingScreenState`, `SentToProviderLog`, and `ScreenObserver` directly in `src/main/services/perception.ts`. Reuse `LocalMemoryService.isExcluded()` and `redactIndianPii()` directly (zero duplicate privacy lists). Observation defaults to `OFF` (`awareness.enabled: false`), never captures screenshots on a timer, stores rolling context strictly in RAM (expiring, max 12 events), and enforces a separate `dailyProactiveTokenCap` through `QuotaScheduler` so interactive commands always take priority.
- **D025 — Persistent Local Watchers Extending `executor.ts`**: Extend `WatcherConditionSchema` (`process_exits`, `build_failed`) and implement `WatcherManager` in `src/main/services/watchers.ts` using atomic JSON persistence (`watchers.json`) so watchers survive restart, fire once with zero model calls while waiting, and act only if pre-authorized and low-risk.
- **D026 — Calm Proactive Speaking (`src/main/services/proactive.ts`)**: Hard cap of 3 unprompted remarks/hour, default mode `'important'`, suppressed during calls/fullscreen/typing, snooze via `"abhi nahi"` (30 min), and per-kind dismissal learning. Offer only — never act silently.
- **D027 — Safe Mid-Task Interrupt & Redirect (`AgentLoop` + `AgentSessionManager`)**: Store `suspendedGoal` + completed steps when a user says `"pehle ye karo"`, `"nahi, doosra wala"`, or `"wait"`, confirm in one short line, and allow resuming the previous goal on request.

## Gemini Live Voice Core Rebuild (2026-12-26)

- **D028 — Single Persistent `models/gemini-4-live` WebSocket Voice Core**: Rebuilt the default voice & floating-bar path on Gemini Live `BidiGenerateContent` using Node 24's built-in `WebSocket` (zero new npm deps). One persistent session streams 16 kHz Int16 LE PCM mic audio in, plays back gapless 24 kHz Int16 LE PCM audio out, supports immediate barge-in/interruption (`serverContent.interrupted`, `Esc`, `"ruko"`), emits live input/output transcripts, persists `sessionResumptionUpdate.newHandle` across disconnects/`goAway`, and calls exactly 8 direct `functionDeclarations` (`open_app`, `open_url`, `search`, `close_window`, `type_or_paste`, `volume`, `screen_look`, `write_and_run_code`). Probed live against configured Gemini key: `models/gemini-4-live` returned `setupComplete`. Python `write_and_run_code` saves & read-back-verifies inside `Documents\Zyp\scratch\` and launches IDLE editor (`pythonw -m idlelib -e <file>`), never the bare shell unless explicitly requested. The legacy STT/understand/router/planner/critic/TTS pipeline stays strictly as a quiet fallback when Live is unavailable or no Gemini key exists.

## Reliable Browser Control (2026-12-26)

- **D029 — Structured Playwright Pipe Browser Control in Gemini Live**: Extended existing `ZypBrowserLayer` (`src/main/browser/playwrightLayer.ts`) and `LiveToolExecutor` (`src/main/live/tools.ts`) with zero new agents and zero new deps. Uses installed Edge/Chrome with dedicated persistent Zyp profile over Playwright's default stdio pipe (no open debugging port; no cookie/password reads). Exposes `read_page`, `open_url`, `search`, `click`, `type_into`, `press_key`, `scroll`, `go_back`, `browser_tabs`, `wait_for` alongside desktop tools. Every click/type verifies page fingerprint change (`url`/`title`/`scrollY`/`textHash`/`elementCount`) across up to 3 strategies, capturing a fallback screenshot ONLY if all 3 structural strategies fail. Harmless cookie/consent popups auto-dismiss; login/CAPTCHA/OTP halt immediately and prompt the user; send/post/buy/book/delete/pay/submit buttons and non-search form Enter submits always require explicit confirmation.
