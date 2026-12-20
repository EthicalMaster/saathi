# Changelog

## 0.1.0 — 2026-12-20

Initial complete autonomous build of **Saathi**:
- Electron + TypeScript (strict) + React scaffold with Vitest, ESLint, Prettier, and typed IPC (`src/shared/ipc.ts`).
- Atomic, Zod-validated `ConfigStore` with corrupt-config backup & recovery, migration hook, and secret-redacting Pino logger with ring buffer.
- `SecretStore` backed by Electron `safeStorage` with `.env` dev fallback and masking.
- Multi-provider adapters: **Groq** (chat, tools, vision, Whisper STT, 429 `retry-after`), **Gemini** (vision, function calling, audio STT), **OpenAI-compatible**, **OpenRouter**, **Ollama (local)**, and **Mock**.
- `ModelRegistry` with capability inference, disk caching + TTL, user custom models, and runtime deprecation tracking.
- `ProviderRouter` with ordered per-capability fallback chains, exponential backoff + jitter, `retry-after`, circuit breaker, 404 model dropping, auth disabling, malformed tool call repair, two-stage vision+tools planning, and attempt log ring buffer.
- ReAct `AgentLoop` with abort token (<500 ms kill switch), step/time/token budgets, loop detection, screenshot hash verification + re-plan, Hinglish/Hindi/English prompt builder, and prompt-injection defense.
- Safety rails: Hands-free / Ask-for-risky / Ask-always modes, risky action class classifier, whitelist support, password-field hard block, and action audit log.
- Desktop drivers: `MockDesktopDriver` and `RealDesktopDriver` (DPI/multi-monitor coordinate math, curved pointer motion, app alias resolver, URL validation, Windows PowerShell/UIAutomation & macOS osascript).
- Voice pipeline: energy-based VAD with barge-in, STT router with typed fallback, wake-word fallback chain (Vosk → PTT → typed), and TTS with OS-native fallback.
- Dashboard UI (Home, Connections, Fallback Chains, Voice, Safety, Logs, Settings), always-on-top Floating Bar (`Ctrl+Space`), system tray, global hotkeys, and ErrorBoundary.
- Documentation, `doctor` script, secrets audit script, manual Notepad smoke script, electron-builder config, and GitHub Actions CI workflow.
