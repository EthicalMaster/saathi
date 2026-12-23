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
