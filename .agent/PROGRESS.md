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
