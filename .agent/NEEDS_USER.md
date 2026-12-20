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
