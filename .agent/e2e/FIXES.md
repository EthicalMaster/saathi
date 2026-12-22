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
