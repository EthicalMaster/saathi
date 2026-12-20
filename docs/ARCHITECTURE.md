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

- **Main process (`src/main/`)**: Config store (atomic + zod-validated), secret store (`safeStorage`), provider adapters, model registry, fallback router + circuit breaker, ReAct agent loop, safety risk classifier, desktop drivers, voice services, system tray, and global shortcuts.
- **Preload (`src/preload/index.ts`)**: Minimal `contextBridge` exposing the typed `SaathiApi` from `src/shared/ipc.ts` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- **Renderer (`src/renderer/`)**: React Dashboard (`#` default) and always-on-top Floating Bar (`#floating`), wrapped in `ErrorBoundary`.
- **Shared (`src/shared/`)**: `brand.ts`, `types.ts`, `schemas.ts` (Zod), and `ipc.ts`.

## Provider Router & Resilience

1. **Per-capability chains** (`vision+tools`, `vision`, `text+tools`, `text`, `stt`, `tts`) defined in `config/providers.default.json` and editable in the UI.
2. **Error handling**:
   - `429` rate limits respect `retry-after`, else exponential backoff with jitter.
   - `5xx`, timeout, and network errors retry up to `maxRetriesPerModel` then fall through.
   - `401`/`403` disables the provider for the session and surfaces a UI status alert.
   - `404` marks the model deprecated for the session and skips it.
   - Malformed tool call JSON triggers one repair prompt retry before falling through.
   - Empty output falls through cleanly.
3. **Circuit breaker** per `providerId:modelId` (`closed` → `open` → `half-open` probe → `closed`).
4. **Two-stage vision+tools mode**: If a selected planner model lacks `vision`, the router automatically asks a vision model in the `vision` chain to describe the screen first.
5. **Attempt log ring buffer**: Logs provider, model, latency, outcome, and token counts while redacting secrets and audio.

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
