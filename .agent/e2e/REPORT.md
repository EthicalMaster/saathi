# Zyp Phase 6 — Final Live End-to-End Report

- **Date**: 2026-12-25
- **Commit base before final E2E fixes**: `ac27cd8` (`origin` = `https://github.com/EthicalMaster/zyp.git`)
- **Automated suite**: `48/48` test files, `269/269` tests PASS (typecheck, ESLint `--max-warnings=0`, Vite + main + preload build)
- **Evals & audits**:
  - `npm run eval:understand`: `64/64` profile (`100.0%`), `63/64` target_app (`98.4%`), `63/64` language (`98.4%`)
  - `npm run eval:tasks`: `30/30` across all 6 profiles (`operator`, `coder`, `researcher`, `navigator`, `writer`, `office`)
  - `npm run eval:voice -- --dry-run`: `SYNTHETIC` (30-command user voice set not yet recorded); prompt hint `206 chars`
  - `npm run eval:classifier`: Rule router `15/15 (100.0%)` vs local Naive Bayes `10/15 (66.7%)` → **kept rule router**
  - `npm run lint:density`: PASS at `1x`, `1.25x`, `1.5x` (5 nav items, `14px` base, `12px` min, 0 small targets, 0 overflow)
  - `npm run audit:secrets`: PASS (no hardcoded key patterns)

## Live End-to-End Runs (`scripts/e2e-phase6.mjs`)

| Scenario | `p6-run1` | `p6-run2` | `p6-run3` | Evidence / Measurement |
| --- | --- | --- | --- | --- |
| a) Startup, Zyp brand & migrated keys | FAIL (`keysOk=false`) → **Fixed** | **PASS** | **PASS** | `title=Zyp`, `legacyInUi=false`, `nav=5`, `fits=true`, `keysOk=true`, `backup=true`, `groq=true`, `gemini=true`, `csp=0` |
| b) 10-turn Hinglish context & persona | PASS | **PASS** | **PASS** | `resolvedFollowUps=3/4`, `seriousHumor=false`, `jokeHumor=true`, `repeatedOpening=false`, live LLM replies (`160/128` and `137/153` chars) |
| c) Sleep, wake & auto-sleep | PASS | **PASS** | **PASS** | `bas=true`, `wakeZyp=true`, `wakeZip=true`, `autoSlept=true` |
| d) Clatter & silence (3-min sim + live fake-mic) | PASS | **PASS** | **PASS** | `vadFalseTriggers=0/9000` (180s synthetic frames) + `tasksDelta=0` on live fake-mic clatter |
| e) Friendly failure presentation (no leaks) | PASS | **PASS** | **PASS** | `technicalLeaks=0/5` (`AbortError`, `"Gemini request aborted"`, `429`, `401`, network off) |
| f) Starter site cards & draft learning | PASS | **PASS** | **PASS** | `sites=13`, `irctcAuto=false`, `linkedinPub=false` (reCAPTCHA not bypassed), `example.org` HTTP 200 `draft->trusted` |
| g) Operator (Notepad, vol, YouTube route, scratch read-back) | FAIL (`yt=undefined`) → **Fixed** | **PASS** | **PASS** | `yt=youtube_search_play`, `vol=volume_up`, `npOpen=completed`, `npClose=completed`, `readBack=true` |
| h) Widget drag (20×), minimize & close | PASS | **PASS** | **PASS** | `scale=1.25`, `maxDrift=0`, `bar=380x56`, `minOk=true`, `closeOk=true` |
| i) Kill switch (`Esc` / `"ruko"` <500ms) | PASS | **PASS** | **PASS** | `killMs=5ms` (`run2`) / `8ms` (`run3`), `ruko=true` |
| Console & CSP cleanliness | PASS | **PASS** | **PASS** | `consoleErrors=0`, `cspWarnings=0` |
| **Total** | `8/10` (2 bugs fixed) | **`10/10 PASS`** | **`10/10 PASS`** | 2 consecutive clean passes |

## Fixes Logged During Live E2E
See [FIXES.md](FIXES.md):
1. Pre-`whenReady()` `userData` + `Local State` sync & self-repair in `src/main/config/migrateLegacy.ts` and `src/main/index.ts` (fixed `keysDecryptOk: false`).
2. Added `open youtube and search/play/find <query>` rule in `src/main/agent/intentRouter.ts` (fixed `yt=undefined`).
