# Live E2E Fixes Log

Every bug, console error, CSP warning, or slowdown discovered during the Final Live E2E stage is recorded here with root cause, fix, regression test, and commit hash.

| # | Scenario | Issue Observed | Root Cause | Fix & Regression Test |
| --- | --- | --- | --- | --- |
| 1 | a) Startup (harness) | `firstWindow()` captured `#floating` orb instead of Dashboard | Both Dashboard and Floating Orb windows open at startup | Updated `scripts/e2e-live.mjs` to wait for and select `!w.url().includes('#floating')`, monitoring console/CSP across both windows |
| 2 | d) Code writing (IDLE) | `Set-Clipboard -Value ''` threw `ArgumentNullException` during read-back | PowerShell 5.1 rejects empty string `-Value ''` and risks mangling multiline/Unicode strings | Added `buildPowerShellWriteClipboardScript()` in `src/main/desktop/realDriver.ts` (`$null` for empty, UTF-8 Base64 for content), safe `readClipboard()`, and short Tkinter settle waits in `src/main/coder/bufferWriter.ts`. Added regression test in `test/unit/stage2CodeWriting.test.ts` |
| 3 | c) Operator (harness) | `page.screenshot()` timed out when YouTube browser opened on top of Dashboard | Occluded Electron window paused compositor frames during capture | Added `safeShot()` (re-focuses Dashboard + `animations: 'disabled'`) in `scripts/e2e-live.mjs` |
| 4 | Visual UI polish | Connections `.card-header` badge wrapped awkwardly; duplicate inline `.toast` showed alongside Sonner toast | Legacy inline toast state remained after adding `sonner`; `.card-header` shared `align-items: center` | Split `.card-header { align-items: flex-start }` in `src/renderer/styles.css` and removed duplicate inline toast from `src/renderer/components/Dashboard.tsx` |

## Phase 4 E2E Fixes (2026-12-22)
- Fixed `scripts/e2e-live.mjs` line 469 (`theme === 'paper'` ReferenceError inside browser `page.evaluate` -> `t === 'paper'`).
- Replaced fixed `2200ms` IDLE launch sleep with `listWindows()` polling for `saathi_e2e_ttt` so Tkinter window creation never races clipboard paste/read-back.

## Phase 5 Fixes (2026-12-23)
- **Widget DPI drag drift (`src/main/index.ts`, `src/shared/widgetGeometry.ts`)**: Replaced `getPosition()`/`getSize()` + `setPosition()` with locked `min/max` + explicit integer `setBounds` using fixed DIP constants (`48×48` orb, `380×56` bar, `380×220` drawer max). Verified `0 px` drift across 250 drags (`real 1.25x`, `1.0x`, `1.25x`, `1.5x`, `2.0x`).
- **Swallowed widget clicks (`src/renderer/components/FloatingBar.tsx`)**: Removed parent header `setPointerCapture` that swallowed button clicks; added explicit `w-no-drag` + `onPointerDown(e.stopPropagation())` on every button (`Send`, `Stop`, `Mute`, `Minimize`, `Close`).
- **Silent orb voice & missing media permissions (`src/main/index.ts`, `src/renderer/components/AudioHost.tsx`)**: Added `setPermissionCheckHandler`/`setPermissionRequestHandler` for `'media'` and created a single hidden `#audio-host` window owning capture, VAD/level metering, calibration, and Web Audio playback so orb voice works with the Dashboard closed.
- **Unused Gemini TTS output (`src/main/providers/adapters/gemini.ts`, `src/main/voice/tts.ts`, `src/main/voice/personas.ts`)**: Probed live Gemini key and switched default to `gemini-3.8-flash-lite-tts` (native `audio/wav`, no double RIFF wrapping), added 3 personas (`Saathi Pro`/`Warm`/`Crisp`), disk WAV cache (`2–3 ms` hit), real Web Audio playback w/ `AnalyserNode` RMS metering, and strict Windows Indian fallback (`hi-IN`/`en-IN`, never `en-GB`/`en-US`).
- **Overcrowded dashboard & visual review (`src/renderer/components/Dashboard.tsx`, `src/renderer/styles.css`)**: Rebuilt on Mockup A (5 labeled nav items, one Indigo `#5b6cf9` accent, flat `1px` surfaces, `14px` base / `12px` min). Round 1–3 polish: distinct `AudioLines` speak pill vs `Mic` mute icon, crisp CSS active sidebar indicator eliminating mid-frame artifact, centered `880px` width across pages, calm plain wake status text.
- **Default theme & `pointerDown` guard**: Switched `config/providers.default.json` default `theme` to `"auto"`, guarded `e.button !== 0 && e.button !== undefined` in `FloatingBar.tsx`, and fixed `Buffer` serialization inside `scripts/e2e-phase5.mjs`.

## Voice Tap Animation & Live Typing Fixes (2026-12-23)
- **Grey hover override on speak button (`src/renderer/styles.css`)**: `.w-icon-btn:hover` overrode `.w-mic-pill`. Raised specificity to `.w-icon-btn.w-mic-pill` / `.w-icon-btn.w-mic-pill.w-orb-listening` so Indigo stays Indigo on hover and emerald stays emerald while listening.
- **Unmistakable live listening feedback (`src/renderer/components/FloatingBar.tsx`, `src/renderer/styles.css`)**: Added emerald `.w-bar-listening` inset border, `.w-orb-listening::after` expanding sonar ring (fits strictly inside `380×56` DIP), 3-bar bouncing equalizer `.w-eq` scaled by live `micLevel`, `"Listening…"` / `"Hearing you…"` placeholder (shortened to avoid clipping inside `380px`), emerald-to-teal `.w-level-strip` meter, and matching `.w-orb-sonar` SVG ring on the collapsed `48×48` orb.
- **Real-time word-by-word typing (`src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/renderer/components/AudioHost.tsx`, `src/renderer/components/FloatingBar.tsx`, `src/renderer/components/Dashboard.tsx`)**: Switched `MediaRecorder.start(600)` so chunk 0 preserves the WebM header; streams rolling snapshots every `750ms` (max 10/utterance, guarded by `sessionId`) to `voice:partialTranscribe` (Groq Whisper, 3.5s abort timeout, hallucination-filtered), broadcasts `voice:partialText`, and smoothly typewrites spoken words right into the floating bar (and Home input) as the user speaks.
- **Auto-VAD end-of-speech stop, cancel-vs-stop, & ready guard (`src/main/index.ts`, `src/renderer/components/AudioHost.tsx`)**: Added `await ctx.resume()`, lower laptop-friendly speech threshold, `1.1s` silence auto-stop (`7s` pure-silence cap, `12s` safety cap), `'cancel'` IPC action on `VOICE_STOP` so the square Stop button discards without transcribing/running, `ensureAudioHostReady()` before sending `start`, and diagnostic status broadcasts for muted/blocked/filtered mic failures.
- **Regression tests**: Added assertions in `test/ui/stage5Ui.test.tsx` for listening state carry-over from orb to bar, equalizer bars, `.w-bar-listening`, `"Listening…"` -> `"Hearing you…"`, and live partial transcript typing.

## Unsolicited Auto-Typing & Ghost Vision Tasks Fix (2026-12-23)
- **Root cause (confirmed via `%APPDATA%\saathi\journals\` at `21:49–21:51 IST`)**: Six consecutive real-desktop `path:vision` tasks fired on Whisper keyboard-click/silence hallucinations (`"."`, `"I'm not too close."`, `"."`, `"Али! Али!"`, `"."`, `"I I don't know."`). `"I'm not too close."` ran on the live desktop for 101s (`useMockDesktop: false`, `safety.mode: "hands-free"`), closing Snipping Tool and interacting with the active window while the user typed feedback.
- **`verbose_json` confidence metadata (`src/main/providers/types.ts`, `src/main/providers/adapters/openaiCompat.ts`)**: Requested `response_format: 'verbose_json'` and surfaced `noSpeechProb`, `avgLogProb`, and `compressionRatio` on `Transcript`.
- **Hardened hallucination filter (`src/main/voice/autoVoice.ts`)**: Drops punctuation-only strings (`"."`, `"..."`), unexpected hallucination scripts (Cyrillic/Arabic/Hebrew/Greek/Thai/CJK/Hangul when expecting EN/HI/Hinglish), `noSpeechProb > 0.55`, `avgLogProb < -1.0`, `compressionRatio > 2.4`, filler phrases (`"I don't know."`, `"hmm"`, `"uh"`, etc.), 3x repeated single-token loops, and short filler stutters (`"I I don't know."`). Passed all confidence fields from both `VOICE_PARTIAL_TRANSCRIBE` and `VOICE_AUDIO_SUBMIT`.
- **Active capture gate & minimize/hide cancel (`src/main/index.ts`)**: `VOICE_AUDIO_SUBMIT` and `VOICE_PARTIAL_TRANSCRIBE` strictly refuse unsolicited/stale submissions when `voiceCaptureActive` is false (keeping low/short diagnostics intact). Minimizing Dashboard cancels Dashboard-started capture; hiding floating bar cancels floating-started capture.
- **Scoped global `Escape` kill switch (`src/main/index.ts`)**: Registered `Escape` dynamically only while voice capture, TTS playback, or an agent task is active, and immediately unregistered it when idle so normal `Esc` keys in other Windows apps are never swallowed.
- **Regression tests**: Added exact journal strings (`"."`, `"Али! Али!"`, `"I I don't know."`, `"I don't know."`, plus confidence/compression checks and Devanagari/Hinglish pass checks) to `test/unit/stage4Voice.test.ts`.

## Prompt Routing & 3-Way Decision Refinements (2026-12-23)
- **Root causes observed in `20:50–22:27 IST` journals**:
  - `"youtube बन करो"` (Whisper homophone for `"बंद"`) missed rule matching and was misrouted by the text LLM to `web_search("youtube")` instead of closing YouTube.
  - `"scroll down"` and `"स्क्रोल करो"` fell through to slow `path:vision` (38s+) instead of fast `scroll`.
  - `"open dashboard"` attempted OS `open_app("dashboard")` instead of opening Saathi's own Dashboard window.
  - `"IITM ki official website kholo"` and `"open website official IIT madras website"` failed in `open_app`; `"Google me jakar IITM ki official website click karo or Login page open karo"` flattened Hinglish action verbs into `?q=`.
  - `"Amazing."` and `"Good evening..."` fell into `path:vision` instead of answering concisely in chat.
- **Fixes (`src/main/agent/intentRouter.ts`, `loop.ts`, `session.ts`, `prompts.ts`, `understand.ts`, `src/main/index.ts`)**:
  - Implemented clean 3-way routing (`tool` | `chat` | `vision`) with wake-word prefix stripping (`normalizeCommandForRouting`), markdown-fenced JSON extraction, and a safety guard preventing close/stop prompts from ever being mapped to `open_app`/`web_search`.
  - Added deterministic fast-path rules for `scroll` (EN/HI/Hinglish), `open_saathi_dashboard` / `hide_saathi_bar`, Devanagari/STT close & open variants (`बन करो`, `बन्द करो`, `खोल दो`, `ओपन करो`), website cue -> cleaned `web_search`, multi-step click/login/install fallthrough to `vision`, and zero-screenshot conversational `chat` replies.
  - Added actionable missing-app fallback wording in `loop.ts` and a conversational no-action rule in `prompts.ts`.
  - Added regression tests covering all real journal failures in `test/unit/intentRouter.test.ts`.

## Phase 6 Final Live E2E Fixes (2026-12-25)
1. **Migrated `safeStorage` key decryption failed (`keysDecryptOk: false` in `p6-run1`)**
   - **Root cause**: `app.setPath('userData', ...)` and `migrateLegacyUserData()` ran inside `app.whenReady()`, after Chromium had already created a fresh random `Local State` (`os_crypt.encrypted_key`) in `%APPDATA%\zyp` (hash mismatch vs `%APPDATA%\saathi\Local State`: `fbe9cb226eb4` vs `4627617dce25`).
   - **Fix**: Moved `app.setName(BRAND.name)`, `app.setPath('userData', ...)`, and `migrateLegacyUserData()` before `app.whenReady()` in `src/main/index.ts`; updated `src/main/config/migrateLegacy.ts` to copy legacy `Local State` alongside `secrets.enc.json` (including automatic self-repair when a prior marker recorded `keysDecryptOk: false`) and added `updateMigrationKeyCheck()`.
   - **Regression test**: `test/unit/stage6Migration.test.ts` (Local State repair test).
2. **`"open youtube and search lofi music"` missed fast-path rule router (`yt=undefined` in `p6-run1`)**
   - **Root cause**: `matchRuleIntent()` handled `"open chrome and search X on youtube"` and `"youtube kholo aur X search karo"`, not `"open youtube and search X"`.
   - **Fix**: Added `^open\s+youtube\s+and\s+(?:search|play|find)(?:\s+for)?\s+(.+)$` in `src/main/agent/intentRouter.ts`.
   - **Regression test**: `test/unit/intentRouter.test.ts`.
