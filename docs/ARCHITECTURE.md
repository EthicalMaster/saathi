# Architecture

## Overview

Saathi uses a turn-based, provider-agnostic **ReAct pipeline** rather than coupling to a single realtime voice API:

```
Wake (Vosk -> PTT -> Typed)
  -> Audio Capture + Energy VAD (speech_start / speech_end / barge_in)
  -> STT Router (Groq Whisper -> Gemini -> Mock / Typed prompt)
  -> ReAct Agent Loop (Observe -> Think -> Risk Check -> Act -> Verify -> Repeat)
  -> TTS Router (Provider TTS -> OS-native speech)
```

## Process Boundaries

- **Main process (`src/main/`)**: Config store (atomic + zod-validated), secret store (`safeStorage` + `.env` loader), provider adapters + schema sanitizer (`src/main/providers/schemaSanitizer.ts`), model registry, capability prober (`probe.ts`), fallback router + circuit breaker, fast-path `IntentRouter`, ReAct `AgentLoop`, shared `AgentRuntime` + `ToolRegistry`, safety risk classifier, desktop drivers (`desktop/`), browser layer (`browser/playwrightLayer.ts`), Researcher (`researcher/deckBuilder.ts`), Navigator safety (`navigator/safety.ts`), Coder (`coder/coderService.ts`), Phase 2 services (`services/`: perception, quota scheduler, task journal, executor, file sandbox, utilities/routines, Sikhao, local memory), voice services (`voice/` including dictation), system tray, and global shortcuts.
- **Preload (`src/preload/index.ts`)**: Minimal `contextBridge` bundled by `scripts/build-preload.mjs` (`esbuild`) exposing the typed `SaathiApi` from `src/shared/ipc.ts` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. Startup self-test (`app:ping`) verifies the bridge on load.
- **Renderer (`src/renderer/`)**: React Dashboard (`#` default) and always-on-top Floating Bar (`#floating`), wrapped in `ErrorBoundary`. Shows a blocking red error banner if `window.saathi` is missing inside Electron, and `"BROWSER PREVIEW - NOT CONNECTED"` outside Electron.
- **Shared (`src/shared/`)**: `brand.ts`, `types.ts`, `schemas.ts` (Zod), and `ipc.ts`.

## Phase 2 Runtime & Services (Not Agents)

- **Profiles (`config/agents/*.json`)**: `operator`, `navigator`, `researcher`, and `coder` run through one shared `AgentRuntime` (`src/main/runtime/agentRuntime.ts`) with `ToolRegistry` enforcing each profile's `allowedTools` allowlist and budgets.
- **Perception budget (`src/main/services/perception.ts`)**: Levels 0–3 (text/UIA/DOM → hash diff `"no change"` = 0 tokens → local OCR → downscaled cropped vision) with TTL cache and per-level token counters.
- **Quota scheduler (`src/main/services/quotaScheduler.ts`)**: Per provider+model RPM/TPM/RPD token buckets, header learning, 429 cooldown + recovery, priority queue, persistence (`quota.json`).
- **Task journal (`src/main/services/taskJournal.ts`)**: Atomic JSON journals supporting checkpoints, crash/quota resume, and honest final reports.
- **Compile-then-run executor (`src/main/services/executor.ts`)**: Schema-validated JSON plans (`A6`) executed with zero model tokens; calls model only to patch a failing step; approved-folder enforcement; watchers; zero `eval`.
- **Sandboxed files & utilities (`src/main/services/fileSandbox.ts`, `utilities.ts`)**: File operations strictly inside approved folders (default Desktop/Documents/Downloads) with Recycle Bin deletion; safe recursive-descent calculator; `RoutineStore`.
- **Browser, Researcher, Navigator, Coder**:
  - `src/main/browser/playwrightLayer.ts`: `playwright-core` persistent Saathi profile (Edge default → Chrome → Chromium fallback), DOM-first `readPage`, `findLinks`, tab ops, translation cache.
  - `src/main/researcher/deckBuilder.ts`: Deduplication, Wikimedia licensed image search helper, outputs `assets/`, `notes.md`, `sources.md`, and real `.pptx` via `pptxgenjs`.
  - `src/main/navigator/safety.ts`: Official `.gov.in`/`.nic.in` domain trust check, look-alike danger warnings, Indian PII redaction, form preview table blocking CAPTCHAs/OTPs/passwords/sensitive IDs.
  - `src/main/coder/coderService.ts`: Git checkpoint/diff/revert, allowlisted command runner, bounded fix loop (max 8 iterations).
- **Sikhao & Dictation (`src/main/services/sikhao.ts`, `src/main/voice/dictation.ts`)**: Teach-by-doing intent recorder (never records passwords/OTP/sensitive fields) compiling to A6 plans; dictation mode transcribing via router + optional rewrite + clipboard paste.
- **Local-first Memory (`src/main/services/memory.ts`)**: Disabled by default (`enabled: false`), text-only, event-driven, PII/secret redaction, domain/app exclusions (banking, password managers, incognito, government login pages), 90-day expiry, hard byte cap, `deleteAll()`, and AES-256-GCM encrypted backup helper with documented Google Drive app-data upload stub (requires user-supplied OAuth client ID + `drive.appdata` token; no Saathi server).

## Provider Router & Resilience

1. **Per-capability chains** (`vision+tools`, `vision`, `text+tools`, `text`, `stt`, `tts`) defined in `config/providers.default.json` and editable in the UI. When real provider keys exist and `allowMockProvider` is `false`, `mock` is stripped from runtime chains.
2. **Schema sanitizer (`src/main/providers/schemaSanitizer.ts`)**: Strips forbidden Gemini schema keywords (`additionalProperties`, `$schema`, `$ref`/`$defs`, `default`, `examples`, etc.) and normalizes OpenAI-compatible strict schemas.
3. **Error handling**:
   - `429` rate limits respect `retry-after`, else exponential backoff with jitter.
   - `5xx`, timeout, and network errors retry up to `maxRetriesPerModel` then fall through.
   - `401`/`403` disables the provider for the session and surfaces a UI status alert.
   - `404` marks the model deprecated for the session, triggers one live re-discovery via `findLiveModels()`, repairs/persists the chain via `onChainRepaired`, or skips cleanly.
   - Malformed tool call JSON triggers one repair prompt retry before falling through.
   - Empty output falls through cleanly.
4. **Circuit breaker** per `providerId:modelId` (`closed` → `open` → `half-open` probe → `closed`).
5. **Two-stage vision+tools mode**: If a selected planner model lacks `vision`, the router automatically asks a vision model in the `vision` chain to describe the screen first.
6. **Attempt log ring buffer**: Logs provider, model, latency, outcome, and token counts while redacting secrets and audio.

## Desktop Control

- `DesktopDriver` interface with `MockDesktopDriver` (used in all automated tests) and `RealDesktopDriver`:
  - Windows: Electron `desktopCapturer` + PowerShell/`user32.dll`/UIAutomation helper (zero flaky native C++ addons).
  - macOS: Electron `desktopCapturer` + `osascript`.
  - Model outputs normalized `0–1000` coordinates, converted to pixels using multi-monitor origin offsets and DPI `scaleFactor`.
  - Smooth quadratic Bezier curved pointer motion.

## Safety Rails

- Risk classifier evaluates tool calls against destructive/sensitive classes (`delete_files`, `send_message`, `payment`, `password_entry`, `close_unsaved`, `shell_command`, `system_setting`).
- Focused password inputs detected via UI Automation are always hard-blocked.
- Kill switch (`Esc` / Stop button / Tray) triggers `SessionAbortController` (<500 ms abort).
