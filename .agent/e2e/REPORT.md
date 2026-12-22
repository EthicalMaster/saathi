# Saathi Phase 4 Live E2E Report

Two consecutive clean full passes executed visibly on Windows x64 (`Electron 35.0.0`, `Node v24.16.0`, `Python 3.13.3`) via `node scripts/e2e-live.mjs`:

- **Pass 1 (`p4-run1b`)**: `.agent/e2e/2026-12-22T18-41-19-472Z-p4-run1b/` — **14/14 PASS** (64s)
- **Pass 2 (`p4-run2`)**: `.agent/e2e/2026-12-22T18-44-25-420Z-p4-run2/` — **14/14 PASS** (47s)

| Scenario | Pass 1 | Pass 2 | Fixes Made | Evidence |
| --- | --- | --- | --- | --- |
| a) Startup | PASS | PASS | — | `ping.ok=true`, Electron `35.0.0`, `cspWarnings=0` |
| b) Connections & Cost Guard | PASS | PASS | — | `groq`, `gemini`, `openrouter`, `openai-compat` all `OK`, `635` models, `20/20` probes, `paidBadges=3`, `nonMock=true` |
| c) Continuity | PASS | PASS | Added English/Devanagari referentials + active-file matching in `src/main/memory/tiers.ts` | `seqOk=true`, voice memory recall matched `meeting` |
| d) Skill reuse | PASS | PASS | — | `hit=true`, `steps=1` (0 planning calls) |
| e) Speed & Latency | PASS | PASS | — | Fast intents: `volume` ~864–1081ms, `notepad open` ~663–918ms, `notepad close` ~1813–1844ms |
| f) Code writing (IDLE) | PASS | PASS | Replaced fixed sleep with `listWindows()` polling for `saathi_e2e_ttt` | `compile=true`, `smoke=true`, `verified=true`, exact hash `a83f63e1bf7fead5` (1156 chars) |
| g) Navigator | PASS | PASS | — | `lang=mixed`, `fields=7`, look-alike `danger`, `india.gov.in` HTTP `200` |
| h) Researcher / Writer / Office | PASS | PASS | — | 3-slide `.pptx` ok, `writerBlocked=true`, `.xlsx` formula `=SUM(B2:B3)` read-back ok |
| i) Voice & Indian Voice Policy | PASS | PASS | — | `fakeMic=true`, `"ruko"` stop ok, hallucination dropped, `en-IN` chosen over `en-GB` |
| j) Chaos (calm replies) | PASS | PASS | — | `7` raw fault types injected, `leaks=0` |
| k) Quota & Spend Ledger | PASS | PASS | — | `pauses=2`, `user429=0` |
| l) Widget & 3 Themes | PASS | PASS | Fixed `t === 'paper'` typo in `e2e-live.mjs`, `80×80` unclipped orb + `232px` bar | `orbWin=true`, drag/snap ok across `aurora`, `paper`, `midnight` |
| m) Kill switch | PASS | PASS | — | `2 ms` (Pass 1) / `4 ms` (Pass 2), well under 500 ms |
| Console & CSP cleanliness | PASS | PASS | — | `consoleErrors=0`, `cspWarnings=0` |

See `.agent/e2e/FIXES.md` for every fix applied and `media/design-review/round3/` for the 3-round visual review screenshots.
