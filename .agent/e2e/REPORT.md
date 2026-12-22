# Live End-to-End Test Report

Date: 2026-12-22
Environment: Windows (`win32` x64), Electron `35.0.0`, Node `v24.16.0`, Python `3.13.3` with `idlelib`, `playwright-core` `_electron.launch` (visible, non-headless), real `.env` keys (masked/redacted in logs & screenshots).

## Consecutive Full Passes
- **Pass 1 (`2026-12-22T16-54-03-828Z-run1`)**: **13/13 PASS**, `consoleErrors=0`, `cspWarnings=0`
- **Pass 2 (`2026-12-22T16-58-04-683Z-run2`)**: **13/13 PASS**, `consoleErrors=0`, `cspWarnings=0`

## Scenario Results

| Scenario | Pass 1 | Pass 2 | Fixes Made | Evidence |
| --- | --- | --- | --- | --- |
| a) Startup | PASS | PASS | #1 (harness selects Dashboard over `#floating` orb) | `ping.ok=true`, Electron `35.0.0`, `bridgeErrors=0`, `cspWarnings=0`; `a_startup.png` |
| b) Connections | PASS | PASS | — | All 4 real providers OK (`groq` ~522-573ms, `gemini` ~336-381ms, `openrouter` ~1470-1667ms, `openai-compat` ~1064-1152ms), **636** live models found, `20/20` probes, `nonMock=true`; `b_connections.png` |
| c) Operator | PASS | PASS | #3 (`safeShot` refocus) | Notepad open/close, Calculator, vol up/down, YouTube lofi, close tab — all `completed/fast`; `c_operator.png` |
| d) Code writing (IDLE) | PASS | PASS | #2 (PowerShell `$null` empty clipboard + UTF-8 Base64 + settle waits) | `py_compile=true`, scripted X-win smoke `true`, IDLE idempotent paste `verified=true` (`hash=a83f63e1bf7fead5`, 1156 chars exact match, zero staircase/duplicates); `d_code_idle.png` |
| e) Navigator | PASS | PASS | — | `gov-form-mixed.html` (`lang=mixed`, 7 fields, sensitive flagged `user_must_enter`, `neverAutoSubmit=true`), fake domain `danger`, live `https://www.india.gov.in/` HTTP `200`; `e_navigator.png` |
| f) Researcher | PASS | PASS | — | Real `presentation.pptx` (`62,663 bytes`), `notes.md`, `sources.md`; `f_researcher.png` |
| g) Coder | PASS | PASS | — | Git checkpoint created, seeded `math.js` bug fixed in 2 iterations, diff verified, reverted cleanly; `g_coder.png` |
| h) Sikhao | PASS | PASS | — | Start/stop cleanly, routine saved, replayed deterministically, cleaned up; `h_sikhao.png` |
| i) Voice | PASS | PASS | — | Fake mic capture stream active (`getUserMedia` w/ Chromium fake WAV flags), hallucination filtered, `"ruko"` barge-in stop verified, Stop button clicked; `i_voice.png` |
| j) Quota | PASS | PASS | — | 20-step throttled simulation: `pauses=2`, `user429=0`, `totalTokens=8000`; `j_quota.png` |
| k) Widget & Themes | PASS | PASS | #4 (polish: removed duplicate inline toast, aligned `.card-header`) | `orbWin=true`, drag + edge snap `snapped=(1451,156)` / `(1452,136)`, expand/collapse; `k_*.png` |
| l) Kill switch | PASS | PASS | — | `stopAgent()` latency **`3 ms` (Pass 1) / `5 ms` (Pass 2)** (well under 500 ms); `l_killswitch.png` |
| Console & CSP cleanliness | PASS | PASS | — | `consoleErrors=0`, `cspWarnings=0` on both Dashboard and Floating Orb |

## Security & Cleanup Verification
- Real control restricted strictly to Notepad, Calculator, IDLE (`Documents\Saathi\scratch\`), and read-only public/local pages.
- No personal data or real forms submitted; temporary files/routines/repos deleted and original config restored after each run.
- API keys masked in UI (`gsk_...`, `AQ.A...`, `sk-o...`, `sk-p...`) and redacted in logs; screenshots & WAV fixtures ignored by `.gitignore`.

## Remaining Human-Only Checks (`.agent/NEEDS_USER.md`)
- Real microphone in a noisy room with live Hinglish/Hindi speech
- Multi-monitor physical dragging & DPI scaling inspection across two displays
- Visual subjective review of Light theme toggle inside Settings UI & clicking expanded Orb command bar
