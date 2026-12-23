# Saathi Voice Architecture & Guide

Saathi uses a **single hidden audio host window (`#audio-host`)** owned by the main process. Both the **48×48 floating orb** and the **Dashboard** are thin IPC controllers, so voice capture and playback work identically even when the Dashboard window is closed.

## Voice Modes
| Mode | How it works | Default |
| --- | --- | --- |
| **Tap** | Click the floating orb (or **Test mic**) to start/stop listening. | Default when offline wake model is absent |
| **Hold** | Press and hold the orb (>340 ms) or press `Ctrl+Alt+Space`. | Available anytime |
| **Hands-free** | Always listening with VAD + wake phrase (`"Hey Saathi"` / `"Saathi"`) + 20 s conversation window. | Optional offline wake model |

Media permissions (`setPermissionRequestHandler` and `setPermissionCheckHandler`) are configured for every Saathi session and window.

## Personas (Cross-Language Delivery)
| Persona | Gemini Voice | Style |
| --- | --- | --- |
| **Saathi Pro** *(default)* | `Charon` | Calm, composed, confident assistant (male) |
| **Saathi Warm** | `Kore` | Warm, approachable, natural assistant (female) |
| **Saathi Crisp** | `Puck` | Brisk, clear, concise delivery |

Each sentence is auto-classified (`hi` Devanagari, `hinglish` Roman with Hindi markers, or `en` English) and sent with a tailored natural Indian accent/style prompt.

## TTS Engine Chain
1. **Disk cache (`<userData>/tts-cache/`)** — Instant zero-quota replay for acknowledgements (`"Theek hai"`, `"Ek second"`, `"Ho gaya"`) and repeated replies.
2. **Gemini TTS (`gemini-3.8-flash-lite-tts` default)** — Live-probed native `audio/wav` generation played through Web Audio API inside `#audio-host` with real `AnalyserNode` RMS metering.
3. **Offline Neural Pack (Evaluated — Optional)** — **Kokoro-82M (`kokoro-js`)** (Apache 2.0, English + Hindi v1.0) is recommended over Piper (mixed non-commercial voice licenses). See `.agent/DECISIONS.md` **D013**.
4. **Windows Indian Voices (Last Resort)** — Strictly prefers `hi-IN` (`Hemant`, `Kalpana`) for Hindi Devanagari (converting Hinglish to Devanagari when using `hi-IN`) and `en-IN` (`Ravi`, `Heera`) for English/Hinglish. Never picks `en-GB` or `en-US` while any Indian voice exists.

## Adding Better Windows Voices (Optional Offline Fallback)
1. Open **Windows Settings → Time & language → Speech**.
2. Under **Manage voices**, click **Add voices**.
3. Select **Hindi** and **English (India)** and install.

## Troubleshooting ("Why didn't it respond?")
Open **Voice → Show details — Why didn't it respond?** to inspect the last 10 audio segments (duration, RMS level, noise floor, speech detection, STT transcript, filter reason, routed profile, and result). Use **Calibrate noise (3s)** when switching microphones or rooms.

If Windows blocks microphone access: **Settings → Privacy & security → Microphone → Let desktop apps access your microphone**.
