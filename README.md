# Zyp

[![CI](https://github.com/EthicalMaster/zyp/actions/workflows/ci.yml/badge.svg)](https://github.com/EthicalMaster/zyp/actions/workflows/ci.yml)

**Zyp** *(formerly Saathi)* is a hands-free voice desktop and browser assistant for **Windows (primary)** and **macOS (secondary)** built with Electron, TypeScript (strict), and React. Say **"Hey Zyp"** (or press `Ctrl+Space` for the floating command bar), speak in **Hindi, English, or Hinglish**, and Zyp uses a **fast-path Intent Router** for common actions plus a token-frugal, quota-aware **ReAct loop** with multi-provider fallback chains and hard safety rails.

> Working name is defined in a single place: [`src/shared/brand.ts`](src/shared/brand.ts).

## Phase 2 Architecture & Capabilities

- **One shared `AgentRuntime` + JSON profiles** (`config/agents/*.json`): `operator`, `navigator`, `researcher`, and `coder` (see [`docs/AGENT_PROFILES.md`](docs/AGENT_PROFILES.md)).
- **Perception budget (Levels 0–3)**: text/UIA/DOM state first, cheap screen hash diff (`"no change"` = 0 tokens), local Windows OCR when available, cropped downscaled vision only when needed.
- **Quota scheduler & reliable task journals**: RPM/TPM/RPD buckets, header learning, 429 cooldown & recovery, atomic task journals for crash/quota resume.
- **Compile-then-run executor**: schema-validated JSON plans (`A6`) executed with zero model calls; patches only on step failure; watchers replace polling.
- **Fast-path Intent Router**: EN/Hindi/Hinglish rules (with cheap text-only LLM fallback) for window/app management (`WM_CLOSE` graceful close, never auto-clicking "Don't Save"), Edge/Chrome tabs & YouTube search, volume/media/brightness/`ms-settings:`/folders/timers, sandboxed file ops (approved folders, Recycle Bin delete), safe calculator, and Routines.
- **Shared Playwright browser layer (`playwright-core`)**: persistent Zyp profile (Edge default, Chrome/Chromium fallback), DOM-first `read_page`, link discovery, and translation caching.
- **Researcher**: multi-tab DOM search, deduplication, licensed image lookup (Wikimedia Commons / Unsplash / Pexels / Pixabay), outputs `assets/`, `notes.md`, `sources.md`, and real `.pptx` decks via `pptxgenjs`.
- **Navigator**: `.gov.in`/`.nic.in` domain trust check, loud look-alike warnings, Hindi/English/mixed form preview tables, PII redaction (Aadhaar/PAN/passport/card/OTP), hard refusal on CAPTCHAs, OTPs, and payments (see [`docs/NAVIGATOR_SAFETY.md`](docs/NAVIGATOR_SAFETY.md)).
- **Coder**: approved workspace folders, git checkpoints + diff + revert, allowlisted command runner, bounded fix loop (max 8 iterations).
- **Sikhao & Hinglish dictation**: teach-by-doing intent recorder (skips passwords/OTP/sensitive fields) compiling to A6 plans; dictation mode with optional rewrite + clipboard paste.
- **Local-first Memory (off by default)**: text-only, event-driven, 90-day expiry, size cap, domain/app exclusions (banking, incognito, password managers, gov logins), PII/secret redaction, one-click delete, AES-256-GCM encrypted backup helper.

## Phase 3 Highlights

- **Fully wired Dashboard & Orchestrator**: Every service (`Capabilities`, `Quota`, `Routines`, `Workspaces`, `Memory`, `Agents`, `Tasks`, `Research`, `Navigator`, `Coder`, `Sikhao`) is reachable via IPC, preload, and dedicated Dashboard tabs. See [`docs/WIRING_MATRIX.md`](docs/WIRING_MATRIX.md).
- **Reliable Code Writing (`src/main/coder/bufferWriter.ts` + `config/playbooks/*.md`)**: Multi-line, `>80`-char, non-ASCII, or indented text is **never** typed with keystrokes — it automatically uses save-clipboard → `Escape` (dismiss autocomplete) → `Ctrl+A` → `Ctrl+V` → restore-clipboard → hash read-back → single retry → approved scratch-file fallback (`Documents\Zyp\scratch\`). Active window titles are guarded before every paste.
- **Understand Stage (`src/main/agent/understand.ts`)**: Schema-validated `TaskSpec` with Hinglish follow-up context, noisy STT normalization, high-ambiguity single clarifying question, and `npm run eval:understand` (64-case dataset: **100.0% profile routing / 98.4% target_app**; see [`docs/EVAL_NOTES.md`](docs/EVAL_NOTES.md)).
- **Auto Voice Mode & Stop Controls (`src/main/voice/autoVoice.ts`)**: Push-to-talk, Wake word, and Auto continuous conversation modes with Whisper hallucination filtering, self-TTS echo gate, high-priority voice stop words (`"ruko"`, `"stop"`, `"chup"`, `"band karo"`), `Mute mic`, TTS speed control, and a prominent Stop button.
- **Floating Orb Widget & UI Polish**: Transparent frameless ~56px always-on-top orb (non-focusable when collapsed), IPC drag + edge snap + per-monitor position memory, spring expand/collapse, `Ctrl+K` command palette, dark/light/auto themes, `Reduce motion` setting, collapsible animated sidebar, Radix switches, and Sonner toasts.

## Phase 4 Highlights

- **More Providers + Cost Guard**: Added **Anthropic (Claude)** (`x-api-key`, `anthropic-version`, `cache_control` prompt caching, `/v1/models` pagination, 429/529 `retry-after`, schema sanitizer) and **DeepSeek** (OpenAI-compatible preset), dynamic OpenAI-compatible custom presets in **Connections**, `Paid` badges, daily/monthly spend caps with editable price tables, and hard-cap enforcement inside `ProviderRouter` + `Spend Ledger` on **Quota**.
- **4-Tier Local Memory & Context Continuity (`src/main/memory/tiers.ts`)**: Working memory (active app/file/window/goal stack), Episodic history (last 50 tasks persisted w/ compression), Semantic user facts (refusing Aadhaar/PAN/passwords/bank numbers), Procedural A6 **Skill Library** (ranked deterministic reuse w/ zero planning tokens), EN/HI/Hinglish continuity detector (`continue`/`related`/`new`), and direct voice memory commands (`"yaad rakho"`, `"bhool jao"`, `"pichla kaam kya tha?"`).
- **Speed & Intelligence**: `LatencyTracker` (`p50`/`p95` stats on **Logs**), instant canned acks (`"Theek hai"`), hedged interactive races (off for paid), `Critic` checkpoint verification (`src/main/services/critic.ts`), and 2 new config-only profiles: **`writer`** (draft-only, `send_message` blocked) and **`office`** (real zero-dep `.xlsx` creator w/ formulas & read-back verify in `src/main/office/tableBuilder.ts`).
- **No Raw Errors (`src/main/services/replyEngine.ts`)**: 17-class failure taxonomy with ordered recovery steps and 6+ rotated warm replies per class in EN, HI, and Hinglish. Zero stack traces, HTTP codes, or JSON blobs reach UI or TTS (verified by chaos tests).
- **Natural Indian Voice & Voice Lab (`src/renderer/components/VoiceLab.tsx`, `src/main/voice/indianVoice.ts`)**: Language-aware voice picker (`hi-IN` / `en-IN` / Gemini TTS `responseModalities: ['AUDIO']` PCM→WAV), speech normalizer (₹, URLs, emojis, abbreviations), Hinglish→Devanagari speech conversion for `hi-IN` OS voices, canned audio cache, and a redesigned Voice Lab.

## Phase 5 Highlights

- **Single Hidden Audio Host (`#audio-host`)**: Microphone capture, VAD/level metering, 3 s noise-floor calibration, STT upload, and real Web Audio playback with `AnalyserNode` RMS verification live in a dedicated hidden renderer window so the **48×48 floating orb** works even with the Dashboard closed. Media permissions are granted explicitly for every session.
- **Rebuilt Fixed-DIP Floating Widget (`src/shared/widgetGeometry.ts`)**: Collapsed `48×48` DIP SVG audio-reactive orb, expanded `380×56` DIP single-row bar (`AudioLines` speak, input, Send, Stop, Mute, Minimize, Close to tray). Zero `getSize()` read-backs, explicit `setBounds` + locked min/max sizes, `display-metrics-changed` handling — verified **0 px DIP drift** across 250 drags at `real` (`1.25x`), `1.0x`, `1.25x`, `1.5x`, and `2.0x`.
- **Gemini 3.8 Flash Lite TTS Personas (`src/main/voice/personas.ts`)**: *Zyp Pro* (`Charon`), *Zyp Warm* (`Kore`), *Zyp Crisp* (`Puck`), disk WAV cache (`<userData>/tts-cache/`), per-language saved voices, language-aware accent/style prompts, Windows Indian voice last-resort fallback (`hi-IN`/`en-IN`, never `en-GB`/`en-US`), and `"Why didn't it respond?"` segment diagnostics. See [`docs/VOICE.md`](docs/VOICE.md).
- **Minimal 5-Item Indigo Dashboard**: Rebuilt on Mockup A (`docs/design/mockup-a.html`) — 5 labeled nav items (`Home`, `Activity`, `Voice`, `Connections`, `Settings`), one calm Indigo accent (`#5b6cf9`), flat `1px` surfaces, `14px` base / `12px` min, `>=32px` targets, progressive disclosure (`Show details` / `Advanced mode`), verified by `npm run lint:density` at `100%`, `125%`, and `150%`, and a 3-round design review (`media/design-review/phase5/`).
- **Aurora / Paper / Midnight Theme & 3-Round Design Review**: Deep ink-navy *Aurora* (default), warm *Paper* light, and true-black *Midnight* AMOLED themes with saffron→magenta→indigo accent gradient, thin scrollbars, WCAG AA button contrast, 40px+ targets, 80×80 unclipped floating orb window with right-click native menu, and 3-round screenshot audits saved in `media/design-review/`.

## Troubleshooting

- **Missing `electron.exe` after `npm ci` (Windows / Node 24)**: Run `npm run ensure:electron` (also invoked automatically via `prestart` on `npm start`). It extracts the cached Electron zip via PowerShell when `extract-zip` exits early.
- **Windows Defender warning on `electron.exe` / `Zyp.exe`**: Add your local project folder to Windows Security → Virus & threat protection → Exclusions.
- **Non-admin Windows packaging error (`winCodeSign` symlink)**: Use `npm run package:win:unsigned` locally.

## Quick Start (Clone → First Command)

```bash
npm ci
cp .env.example .env
# Optional: add GROQ_API_KEY and/or GEMINI_API_KEY to .env (or use the UI Connections page)
npm run doctor
npm start
```

> **Zero-key mode:** Even with no API keys set, Zyp starts immediately using the built-in **Mock provider** and **Mock Desktop Driver** so you can explore the Dashboard, Floating Bar, and safe demo tasks right away.

## Provider Setup

| Provider | How to get a key | Strengths |
| --- | --- | --- |
| **Groq** (recommended) | Create a key at https://console.groq.com/keys | Ultra-fast Whisper STT (`whisper-large-v3-turbo`, `whisper-large-v3`) and Llama vision/tools |
| **Gemini** (recommended) | Create a key at https://aistudio.google.com/apikey | Multimodal vision + function calling (`gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`) |
| **OpenRouter** | Create a key at https://openrouter.ai/keys | Unified gateway including free vision/tool models |
| **Anthropic (Claude)** *(Paid)* | Create a key at https://console.anthropic.com/settings/keys | Messages API w/ prompt caching, tool use, and vision escalation |
| **DeepSeek** *(Paid)* | Create a key at https://platform.deepseek.com/api_keys | Strong reasoning & Coder escalation tier (OpenAI-compatible) |
| **OpenAI-Compatible** | Use any endpoint (OpenAI, Together, Fireworks, Mistral, LM Studio, vLLM) | Supply Base URL + API key + custom presets in **Connections** |
| **Ollama (Local)** | Install from https://ollama.com, run `ollama serve`, then `ollama pull qwen2.5vl:7b` | Fully offline last-resort fallback |

API keys entered in the **Connections** page are encrypted with Electron `safeStorage` and never logged.

## Permissions

- **Windows:** Settings → Privacy & security → Microphone (enable for desktop apps).
- **macOS:** System Settings → Privacy & Security → Microphone, Screen Recording, and Accessibility.

## Voice & Wake Word

Zyp uses a graceful wake-word fallback chain:
1. **Vosk offline wake engine** (optional — download `vosk-model-small-en-in-0.4` or `vosk-model-small-hi-0.22` into `%APPDATA%\zyp\models\vosk` and install optional `vosk` package).
2. **Push-to-Talk (`Ctrl+Alt+Space`)**
3. **Typed Floating Bar (`Ctrl+Space`)**

Wake phrases: *"Hey Zyp"*, *"Hello Zyp"*, *"Okay Zyp"*.

## Safety Rails

- Modes: **Ask-for-risky** (default), **Hands-free**, **Ask-always**.
- Desktop driver defaults to **Mock** until you explicitly confirm **Real** once (switch visible on Home, Settings, and Floating Bar).
- Real provider keys never silently fall back to Mock: `allowMockProvider` defaults to `false`.
- Even in hands-free mode, risky action classes (deleting files, sending messages/emails, payments/purchases, `Alt+F4` / unsaved close, `force_close`, shell commands, system settings) require **confirmation** unless explicitly whitelisted in **Safety**.
- **Password fields are always hard-blocked** via UI Automation inspection.
- **Navigator hard rules**: never solves CAPTCHAs, never reads/types OTPs, never performs payments, never stores Aadhaar/PAN/passport/bank numbers or passwords.
- **Global kill switch (`Esc`)** aborts the active task in under 500 ms.
- **Strict Content-Security-Policy (CSP)** enforced via Electron session headers and `<meta>` tag (no `unsafe-eval`, no remote scripts).
- **Prompt-injection defense:** On-screen and web text is explicitly treated as untrusted data, never instructions.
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
| `npm run smoke:real` | Real Windows driver smoke test (Notepad, Calculator, and IDLE if installed) |
| `npm run eval:understand` | Run the 64-case multilingual Understand stage eval harness |
| `npm run eval:tasks` | Run the 30-task multi-profile eval across all 6 profiles (incl. `writer` & `office`) |
| `npm run eval:voice` | Compare STT providers/settings on recorded local clips (or labeled synthetic fixtures) |
| `npm run eval:classifier` | Benchmark rule router vs local Naive Bayes intent classifier on held-out commands |
| `npm run bench:latency` | Run the latency overhead benchmark against budgets |
| `npm run ensure:electron` | Verify/repair `node_modules/electron/dist/electron.exe` and `path.txt` |
| `npm run package:win` | Build Windows NSIS installer + portable executable + zip |
| `npm run package:win:unsigned` | Build Windows installer locally without code signing (non-admin friendly) |
| `npm run package:mac` | Build macOS DMG + zip |

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Pipeline, IPC, Phase 2 services, provider router, safety, desktop driver
- [`docs/WIRING_MATRIX.md`](docs/WIRING_MATRIX.md) — Full IPC/preload/UI/test wiring status
- [`docs/PLAYBOOKS.md`](docs/PLAYBOOKS.md) — App playbooks loaded per active window title
- [`docs/EVAL_NOTES.md`](docs/EVAL_NOTES.md) — 64-case Understand eval results & fixes
- [`docs/AGENT_PROFILES.md`](docs/AGENT_PROFILES.md) — Shared `AgentRuntime` and JSON profiles
- [`docs/ADDING_A_CAPABILITY.md`](docs/ADDING_A_CAPABILITY.md) — Adding a new tool plugin
- [`docs/NAVIGATOR_SAFETY.md`](docs/NAVIGATOR_SAFETY.md) — Indian government & multilingual portal hard rules
- [`docs/PROVIDERS.md`](docs/PROVIDERS.md) — How to add a new provider adapter in under 50 lines
- [`docs/SECURITY_NOTES.md`](docs/SECURITY_NOTES.md) — CSP, redaction, safety rails, and `npm audit` triage
- [`docs/AWARENESS.md`](docs/AWARENESS.md) — Phase 7 active screen observation, privacy exclusions, watchers, proactive limits, and free-tier data notice
- [`docs/MANUAL_QA.md`](docs/MANUAL_QA.md) — Manual QA checklist for desktop, voice, browser, and Phase 2 flows

## Acknowledgements

Clean-room implementation inspired by the product concept of [`AryaBandhu/jiwa`](https://github.com/AryaBandhu/jiwa). No code was copied from that repository.

## License

MIT
