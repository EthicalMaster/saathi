# Saathi Build Plan

Status marks: `[ ]` todo, `[x]` done, `[~]` partial.

## M0: Foundations
- [x] M0.1 Scaffold Electron+TS+React, scripts, lint, vitest, `verify` | accept: `npm run verify` passes on a clean clone; app window opens.
- [x] M0.2 Typed IPC, config store (zod, atomic), logging (deps: M0.1) | accept: unit tests for corrupt-config recovery.
- [x] M0.3 `.agent/` files, `.env.example`, README skeleton, `doctor` script (deps: M0.1) | accept: `npm run doctor` executes cleanly.

## M1: Provider core
- [x] M1.1 Types, registry, model capability tags, disk cache with TTL (deps: M0.2) | accept: registry unit tests pass including cache TTL and user models.
- [x] M1.2 Mock adapter + deterministic test harness (deps: M1.1) | accept: mock adapter returns deterministic text/tool/stt/tts responses.
- [x] M1.3 Generic OpenAI-compatible adapter (chat, tools, vision, streaming, transcribe) (deps: M1.1) | accept: contract tests with mocked HTTP pass.
- [x] M1.4 Groq adapter (chat, tools, vision, Whisper STT, rate-limit handling) (deps: M1.3) | accept: contract tests with mocked HTTP; live smoke test skips cleanly without `GROQ_API_KEY`.
- [x] M1.5 Gemini adapter (vision, function calling, audio STT) (deps: M1.1) | accept: contract tests with mocked HTTP; live smoke test skips cleanly without `GEMINI_API_KEY`.
- [x] M1.6 OpenRouter preset + Ollama adapter (deps: M1.3) | accept: shared contract-test suite passes for every adapter.

## M2: Router and fallbacks
- [x] M2.1 Fallback chains per capability, config schema, defaults (deps: M1.6) | accept: schema validation + chain resolution tests pass.
- [x] M2.2 Retry/backoff/jitter, timeouts, `retry-after` (deps: M2.1) | accept: tests verify 429 retry-after and backoff behavior.
- [x] M2.3 Circuit breaker, model-deprecation handling, malformed-tool-call repair (deps: M2.2) | accept: circuit breaker opens/half-opens/closes; 404 drops model; bad tool JSON retries once with repair prompt.
- [x] M2.4 Attempt log ring buffer (deps: M2.3) | accept: ring buffer logs attempts with redacted metadata; tests simulate 429, 500, timeout, auth failure, empty output, bad tool JSON and prove ordered fallthrough & recovery.

## M3: Agent loop (first vertical slice, typed input only)
- [x] M3.1 Tool schemas + `MockDesktopDriver` + screenshot pipeline (downscale) (deps: M0.2) | accept: tool zod schemas validate; downscale caps longest edge; MockDesktopDriver tracks state.
- [x] M3.2 ReAct loop with abort token, step/time budgets, loop detection (deps: M2.4, M3.1) | accept: loop runs to finish, enforces budgets, detects 3x repeated actions, aborts <500ms.
- [x] M3.3 Verification step and re-plan on failure (deps: M3.2) | accept: diff hash check triggers re-observe/re-plan when screen unchanged.
- [x] M3.4 Risk classifier + confirmation flow + kill switch (deps: M3.2) | accept: risky actions require confirmation even in hands-free mode; password fields refused; kill switch aborts <500ms.
- [x] M3.5 System prompt (Hinglish-aware, injection-safe) + fixture integration tests (deps: M3.3, M3.4) | accept: Hinglish fixtures in `test/fixtures/commands.json` drive mock desktop to `finish`; prompt-injection test passes.

## M4: Real desktop driver
- [x] M4.1 `RealDriver` (input, DPI/multi-monitor mapping, human-like movement) (deps: M3.1) | accept: unit tests for coordinate mapping at 100/125/150/200% DPI + multi-monitor.
- [x] M4.2 Window listing, app resolver, URL opening (deps: M4.1) | accept: app alias resolver and safe URL validation tests pass.
- [x] M4.3 Manual smoke script (Notepad: open, type, verify) (deps: M4.2) | accept: `scripts/smoke-notepad.ts` exists and is documented.

## M5: Voice
- [x] M5.1 Audio capture + VAD (deps: M0.2) | accept: energy-based VAD tests detect speech start/end and barge-in.
- [x] M5.2 STT through router (Groq Whisper first), with local/typed fallback (deps: M2.4, M5.1) | accept: fixture WAV tests through mock STT path pass.
- [x] M5.3 Wake word chain (Vosk/alternative, PTT, typed) (deps: M5.1) | accept: wake chain degrades cleanly when engine/mic is missing.
- [x] M5.4 TTS (provider or OS-native), barge-in (deps: M2.4) | accept: TTS router falls back to OS-native/stub and supports abort.

## M6: UI
- [x] M6.1 Dashboard shell, theme, navigation (deps: M0.2) | accept: React dashboard renders with dark/light theme and keyboard nav.
- [x] M6.2 Connections page: add/test keys, model discovery list with filters, custom model, refresh (deps: M6.1, M1.6) | accept: component tests pass.
- [x] M6.3 Fallback-chain editor, Safety page, Voice page, Logs page (deps: M6.1, M2.4, M3.4, M5.4) | accept: component tests pass.
- [x] M6.4 Floating bar with status cards; tray (deps: M6.1, M3.5) | accept: floating bar component tests pass; tray & global shortcuts wired in main.

## M7: Hardening
- [x] M7.1 Offline mode, config migration, error boundaries, rate/budget limits, secrets audit script, log redaction tests (deps: M6.4) | accept: secrets audit script clean; log redaction & migration tests pass.

## M8: Packaging and docs
- [~] M8.1 `electron-builder` Windows installer + portable (and mac config), GitHub Actions CI workflow (deps: M7.1) | accept: CI workflow valid; `package:win` builds or exact failure logged in BLOCKERS.md.
- [x] M8.2 Full README, `docs/ARCHITECTURE.md`, `docs/PROVIDERS.md`, `docs/MANUAL_QA.md`, `CHANGELOG.md` (deps: M7.1) | accept: docs complete and accurate.

## Final Audit
- [x] FA.1 Complete Section 8 Final Audit checklist and write `.agent/DONE` (deps: M8.1, M8.2) | accept: all 10 audit items verified and logged.
