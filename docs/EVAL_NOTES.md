# Understand Stage Eval Notes

Dataset: `test/fixtures/understand.json` (**64 utterances**: English, Hindi Devanagari, Hinglish, noisy STT, and follow-ups).
Run locally: `npm run eval:understand` (also asserted >=90% in `test/unit/stage3Understand.test.ts` during `npm run verify`).

## Initial Baseline (2026-12-22)
- Profile routing: **62/64 (96.9%)**
- Target app: **60/64 (93.8%)**
- Language: **62/64 (96.9%)**

## Root Causes Fixed from Initial Misses
1. `notepad++` failed `\b` boundary after `+` — fixed with negative lookahead on `notepad` and boundary-free `notepad\+\+`.
2. `calculator.py` falsely matched `calculator` app — fixed with `(?!\.(?:py|js|ts|java|cpp))`.
3. `documents` in `"pan kard apply karne ke documents batao"` falsely matched `explorer` — narrowed Explorer rule to folder phrases (`downloads folder`, `documents folder`, `open downloads`, `open documents`).
4. Devanagari keywords (`स्लाइड`, `सरकारी`, `आधार`, etc.) failed JS ASCII `\b` word boundaries — moved outside `\b...\b`.
5. Added Hinglish markers `karne`/`batao` to `detectRequestLanguage()`.

## After Fixes (2026-12-22)
- Profile routing: **64/64 (100.0%)**
- Target app: **63/64 (98.4%)**
- Language: **63/64 (98.4%)**

Remaining intentional difference: `"ab usme score add karo"` resolves `target_app: "idle"` when preceded by the IDLE tic-tac-toe session context (the test fixture had `expectedApp: null` because it didn't model active context). Documented clearly; eval harness tracks live providers via `npm run eval:understand`.

## Phase 4 Multi-Profile Task Eval (`npm run eval:tasks`, 2026-12-22)
Dataset: 30 mocked end-to-end tasks across all 6 profiles (5 each).
Initial run hit **28/30 (93.3%)** — missed `"debug the failing unit test in repo"` (`operator` instead of `coder`) and `"translate this government form to Hindi"` (`operator` instead of `navigator`).
After adding `debug`/`unit test` to `codeWriteIntent` and `government form` to `isNavigatorIntent`:
- `operator`: **5/5**
- `coder`: **5/5**
- `researcher`: **5/5**
- `navigator`: **5/5**
- `writer`: **5/5** (draft-only verified, `sendBlocked: true`)
- `office`: **5/5** (`.xlsx` formula `=SUM(B2:B2)` read-back verified)
- Total: **30/30 (100.0%)**
