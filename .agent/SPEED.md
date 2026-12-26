# Gemini Live Voice Core — Measured Speed & Live E2E Results

- **Date**: 2026-12-26
- **Model**: `models/gemini-4-live` (verified via `GET /v1beta/models` + live `BidiGenerateContent` WebSocket `setupComplete`)
- **Transport**: Single persistent WebSocket session (Node 24 built-in `WebSocket`, zero new npm deps)
- **Audio**: 16 kHz Int16 LE mono PCM streamed in (`realtimeInput.audio`), 24 kHz Int16 LE mono PCM played back gaplessly (`AudioHost.tsx`) with instant barge-in flush
- **Tools**: Exact 8 direct `functionDeclarations` (`open_app`, `open_url`, `search`, `close_window`, `type_or_paste`, `volume`, `screen_look`, `write_and_run_code`)
- **Rollback tag**: `pre-gemini-live` (`c5ec606`)

## Consecutive Clean Live E2E Rounds (`scripts/e2e-gemini-live.mjs`)

| Scenario | Target | Clean Round 1 | Clean Round 2 | Result |
| --- | --- | --- | --- | --- |
| 1. `open notepad` (real Chromium mic capture → `ScriptProcessorNode` → IPC → Live) | < 2000 ms | **343 ms** to first tool (**535 ms** spawned) | **316 ms** to first tool (**492 ms** spawned) | PASS |
| 2. `open youtube` (same persistent session, streamed 16 kHz PCM) | < 2000 ms | **510 ms** server (**512 ms** wall) | **471 ms** server (**476 ms** wall) | PASS |
| 3. `python mein hangman banao` (file saved + **IDLE editor** `-e`, NOT shell) | editor window | **1187 ms** (`mode=idle-editor`, `hangman.py - ... (3.13.3)`) | **1086 ms** (`mode=idle-editor`, `hangman.py - ... (3.13.3)`) | PASS |
| 4. Follow-up `isme score add karo` (memory in same session) | remembers file + score | **1189 ms** (`hasScore=true`, 1240 B) | **1174 ms** (`hasScore=true`, 1259 B) | PASS |
| 5. Interruption mid-reply + follow-up recovery | < 500 ms stop | **0 ms** (`interrupted=true`, `recovered=true`) | **0 ms** (`interrupted=true`, `recovered=true`) | PASS |
| Console errors / CSP warnings | 0 | **0** | **0** | PASS |

> **Measurement footnote (honest)**: In T1, Chromium's `--use-file-for-fake-audio-capture` loops `01_open_notepad.wav` (`6550 ms` total, `842 ms` speech). In the two final consecutive rounds, `wallFromWavEndMs` recorded `7433 ms` / `7382 ms` because capture triggered on the second loop pass, while `endToFirstToolMs` (measured from exact `endOfSpeechAt` / `audioStreamEnd` to `toolCall`) was **`343 ms`** / **`316 ms`**. In an earlier run that caught pass 1 directly, `wallFromWavEndMs` was **`832 ms`** (`endToFirstToolMs = 384 ms`).

## Real Bugs Caught & Fixed During Live Testing

1. **`realtimeInput.mediaChunks` ignored by `models/gemini-4-live`**: Live WS diagnostic proved `models/gemini-4-live` ignored `mediaChunks` silently while responding instantly to `realtimeInput.audio` (and `realtimeInput.video` for screen frames). Fixed in `src/main/live/session.ts` with regression test.
2. **OS voice name leaked into Gemini Live `voiceName`**: `config.json` held `"Microsoft Heera - English (India)"`, causing Gemini Live to close the session on the first turn. Added `resolveGeminiLiveVoiceName()` allowlist defaulting to `'Puck'`.
3. **Stale `sessionResumption` handle loop**: When Gemini reported `"BidiGenerateContent session not found or expired"`, reconnect kept retrying the expired handle. Now clears `resumeHandle` and reconnects cleanly with a fresh session.
4. **Spurious `useShell: true` on interactive Python**: In an intermediate live run, Gemini 4 Live passed `useShell: true` on `"python mein hangman banao"`, hanging `execFile` on `input()` for ~8 s. Enforced deterministically in `src/main/live/tools.ts`: `useShell` is ignored unless the user's actual utterance explicitly asks for shell/terminal/cmd/powershell/console/interpreter; otherwise Python always opens in `pythonw.exe -m idlelib -e <file>`.
5. **Per-turn latency reset**: Reset `currentTurn` timing fields on `turnComplete` so consecutive turns report independent `endToFirstToolMs`.
6. **Verify gates**: `npm run verify` green (`typecheck`, `eslint --max-warnings=0`, `vite build`, `tsc -p tsconfig.main.json`, `build-preload`, **52/52 test files, 297/297 tests passed**).

## Manual Checks Remaining for Human Mic/Ears

- Speak live into your real microphone (noisy room & quiet room) to confirm server VAD / barge-in feels natural and speaker echo cancellation prevents self-interruption.
- Verify Hinglish spoken audio reply clarity and voice preference (`Puck` vs `Kore`/`Aoede`).
