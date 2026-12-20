# Saathi

[![CI](https://github.com/EthicalMaster/saathi/actions/workflows/ci.yml/badge.svg)](https://github.com/EthicalMaster/saathi/actions/workflows/ci.yml)

**Saathi** is a hands-free voice desktop assistant for **Windows (primary)** and **macOS (secondary)** built with Electron, TypeScript (strict), and React. Say **"Hey Saathi"** (or press `Ctrl+Space` for the floating command bar), speak in **Hindi, English, or Hinglish**, and Saathi observes your screen and executes tasks using a **ReAct loop** with multi-provider fallback chains and hard safety rails.

> Working name is defined in a single place: [`src/shared/brand.ts`](src/shared/brand.ts).

## Quick Start (Clone → First Command)

```bash
npm ci
cp .env.example .env
# Optional: add GROQ_API_KEY and/or GEMINI_API_KEY to .env (or use the UI Connections page)
npm run doctor
npm start
```

> **Zero-key mode:** Even with no API keys set, Saathi starts immediately using the built-in **Mock provider** and **Mock Desktop Driver** so you can explore the Dashboard, Floating Bar, and safe demo tasks right away.

## Provider Setup

| Provider | How to get a key | Strengths |
| --- | --- | --- |
| **Groq** (recommended) | Create a key at https://console.groq.com/keys | Ultra-fast Whisper STT (`whisper-large-v3-turbo`, `whisper-large-v3`) and Llama vision/tools |
| **Gemini** (recommended) | Create a key at https://aistudio.google.com/apikey | Multimodal vision + function calling (`gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`) |
| **OpenRouter** | Create a key at https://openrouter.ai/keys | Unified gateway including free vision/tool models |
| **OpenAI-Compatible** | Use any endpoint (OpenAI, Together, Fireworks, DeepSeek, Mistral, LM Studio, vLLM) | Supply Base URL + API key in **Connections** |
| **Ollama (Local)** | Install from https://ollama.com, run `ollama serve`, then `ollama pull qwen2.5vl:7b` | Fully offline last-resort fallback |

API keys entered in the **Connections** page are encrypted with Electron `safeStorage` and never logged.

## Permissions

- **Windows:** Settings → Privacy & security → Microphone (enable for desktop apps).
- **macOS:** System Settings → Privacy & Security → Microphone, Screen Recording, and Accessibility.

## Voice & Wake Word

Saathi uses a graceful wake-word fallback chain:
1. **Vosk offline wake engine** (optional — download `vosk-model-small-en-in-0.4` or `vosk-model-small-hi-0.22` into `%APPDATA%\saathi\models\vosk` and install optional `vosk` package).
2. **Push-to-Talk (`Ctrl+Alt+Space`)**
3. **Typed Floating Bar (`Ctrl+Space`)**

Wake phrases: *"Hey Saathi"*, *"Hello Saathi"*, *"Okay Saathi"*.

## Safety Rails

- Modes: **Hands-free** (default), **Ask-for-risky**, **Ask-always**.
- Even in hands-free mode, risky action classes (deleting files, sending messages/emails, payments/purchases, `Alt+F4`, shell commands) require **confirmation** unless explicitly whitelisted in **Safety**.
- **Password fields are always hard-blocked** via UI Automation inspection.
- **Global kill switch (`Esc`)** aborts the active task in under 500 ms.
- **Prompt-injection defense:** On-screen text is explicitly treated as untrusted data, never instructions.
- No arbitrary shell tool is enabled by default.
- Zero telemetry — nothing leaves your machine except calls to providers you configure.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server + Electron |
| `npm start` | Build and launch Electron app |
| `npm run verify` | Typecheck + ESLint + build (Vite, main, sandbox-safe preload) + Vitest tests |
| `npm run test:live` | Opt-in live API smoke tests (skips cleanly without keys) |
| `npm run doctor` | Check Node version, config, keys, platform permissions, Vosk & Ollama |
| `npm run audit:secrets` | Scan repository for hardcoded API key patterns |
| `npm run smoke:notepad` | Manual-only Windows smoke script (opens Notepad and types test text) |
| `npm run package:win` | Build Windows NSIS installer + portable executable |
| `npm run package:win:unsigned` | Build Windows installer locally without code signing |
| `npm run package:mac` | Build macOS DMG + zip |

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Pipeline, IPC, provider router, safety, desktop driver
- [`docs/PROVIDERS.md`](docs/PROVIDERS.md) — How to add a new provider adapter in under 50 lines
- [`docs/MANUAL_QA.md`](docs/MANUAL_QA.md) — Manual QA checklist for desktop, voice, and UI

## License

MIT
