# Manual Items Needed From User

These items are **optional** to build/test (the app runs with zero keys using the built-in Mock provider), and required only for live voice/LLM desktop control.

1. **Groq API Key (recommended for fast Whisper STT & Llama vision/tools)**
   - Sign up at https://console.groq.com/keys and create an API key.
   - Add `GROQ_API_KEY=...` to `.env` (for dev) or enter it in the **Connections** page inside the app (stored encrypted via Electron `safeStorage`).

2. **Gemini API Key (recommended fallback / multimodal vision)**
   - Create a key in Google AI Studio: https://aistudio.google.com/apikey
   - Add `GEMINI_API_KEY=...` to `.env` or enter it in **Connections**.

3. **Optional: OpenRouter API Key**
   - Create a key at https://openrouter.ai/keys
   - Add `OPENROUTER_API_KEY=...` to `.env` or enter it in **Connections**.

4. **Optional: Local Ollama (offline fallback)**
   - Install Ollama from https://ollama.com and pull a vision/tools model (e.g., `ollama pull llava` or `ollama pull qwen2.5vl`).
   - Run `ollama serve` (listens on `http://localhost:11434`).

5. **Microphone & Screen Capture Permissions**
   - Windows: Settings → Privacy & security → Microphone (allow desktop apps).
   - macOS: System Settings → Privacy & Security → Microphone, Screen Recording, and Accessibility.

6. **Optional: Offline Wake-Word Model (Vosk)**
   - Without a wake model, Saathi gracefully falls back to **Push-to-Talk (`Ctrl+Alt+Space`)** and the **Floating Bar (`Ctrl+Space`)**.
   - To enable hands-free "Hey Saathi" offline detection, install a small Vosk model (e.g. `vosk-model-small-en-in-0.4` or `vosk-model-small-hi-0.22`) from https://alphacephei.com/vosk/models into `%APPDATA%\saathi\models\vosk` and install the optional `vosk-browser` or `vosk` adapter package.

7. **Optional: Google Drive App-Data Memory Backup OAuth Client**
   - Local Memory is off by default (`enabled: false`). To connect the encrypted backup stub in `src/main/services/memory.ts`, create a Google Cloud OAuth Client ID with scope `https://www.googleapis.com/auth/drive.appdata`.

8. **Human-in-the-Loop Manual QA Verification (Marked `[~]` until confirmed)**
   - Run through [`docs/MANUAL_QA.md`](../docs/MANUAL_QA.md), especially:
     - `[~]` `npm run smoke:real` (Notepad open/type/verify/graceful close + Calculator `25*4=100`).
     - `[~]` Notepad open & close (`"open notepad"`, `"notepad band karo"`).
     - `[~]` Volume control (`"volume badhao"`).
     - `[~]` YouTube lofi (`"youtube pe lofi chalao"`).
     - `[~]` Voice PTT (`Ctrl+Alt+Space`) & 3s mic test on the Voice page.
     - `[~]` Hindi/English mixed government form fixture review (`test/fixtures/gov-form-mixed.html`).
     - `[~]` 5-slide research deck generation & opening `.pptx` in PowerPoint/LibreOffice.
     - `[~]` Coder fix loop on a disposable sample repo inside an approved folder.
     - `[~]` Sikhao record & replay (confirming passwords/OTP are skipped).
     - `[~]` Hinglish dictation rewrite & clipboard paste.
     - `[~]` `npm run package:win:unsigned` verification on target machine (see `.agent/BLOCKERS.md` B002).
     - `[~]` Phase 3 IDLE tic-tac-toe (`"Open IDLE, open a new file, write a tic tac toe game"` — verify zero staircase, paste read-back, `F5` run/output).
     - `[~]` Phase 3 Hinglish IDLE calculator (`"idle mein calculator program likho aur chalao"`).
     - `[~]` Phase 3 Auto voice conversation in Hindi/Hinglish + Stop button + voice `"ruko"`.
     - `[~]` Phase 3 Floating orb dragging, edge snapping, and two-monitor position memory.
     - `[~]` Phase 3 Dark/Light/Auto themes, `Reduce motion`, `Ctrl+K` palette, and visual screenshots into `media/` + idle CPU observation + axe-core visual review.
     - `[~]` Real microphone in a noisy room with live Hindi/Hinglish Auto voice conversation + `"ruko"` spoken barge-in.
     - `[~]` Physical dragging & snapping the Floating Orb across two monitors with differing DPI scale factors.
     - `[~]` Live confirmation of `c) Operator` YouTube tab close behavior against your preferred default browser (avoid closing unrelated personal tabs).
