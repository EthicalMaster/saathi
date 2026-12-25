# Zyp Phase 7 Plan — Active Screen Observation + Jarvis Features

Status marks: `[x]` done (verified), `[~]` partial (human eyes/ears/hardware sign-off), `[ ]` pending.

## STAGE 1: Active screen observation
- [x] 1.1 Three layers in `src/main/services/perception.ts` (zero timer screenshots): (a) local events (window/title/dialog open/close, process exit, Downloads `fs.watch`, browser URL/DOM, optional clipboard), (b) local reading (UIA/DOM first, hash change detection, changed-region OCR hook EN+HI), (c) model only on demand (text first, cropped image only if needed)
- [x] 1.2 In-memory-only rolling screen state (`RollingScreenState`, expiring, never written to disk) fed into context pack so `"ye"`, `"isko"`, `"yahan"` resolve cleanly; refreshed right before acting
- [x] 1.3 Privacy enforced in code: OFF by default (`awareness.enabled: false`), visible indicator when on, one-click + voice pause (`"Zyp, mat dekho"`), reuses `LocalMemoryService.isExcluded()` + `redactIndianPii()` + secret redaction, never reads/OCRs/sends excluded windows (password/bank/incognito/gov login + user exclusions), prompt-injection framing, `"What did you see/send?"` log ring buffer
- [x] 1.4 Budgets: idle CPU <3% & bounded memory (measured: RSS +1–2 MB across 600 switches, `<0.01%` amortized CPU), separate daily proactive token cap via `QuotaScheduler` (user commands always prioritized), backs off on battery saver & fullscreen games/video

## STAGE 2: "Ye kya hai?" (ask about my screen)
- [x] 2.1 Voice/hotkey/command queries (`"ye kya hai?"`, `"explain this error"`, `"summarize this page"`, `"translate this"`, `"draft a reply"`, `"read aloud"`), text-first from live rolling screen state, honest refusal when excluded/unreadable, optional region support

## STAGE 3: Watch and wait
- [x] 3.1 `src/main/services/watchers.ts` extending `WatcherCondition` from `executor.ts` (`file_exists`, `file_stable`, `process_exists`, `process_exits`, `window_appears`, `window_closes`, `ocr_contains`, `url_matches`, `build_failed`) with timeout, zero model calls while waiting, atomic persistence surviving restart, list/cancel, fires once & offers next action (acts only if requested in advance and low-risk)

## STAGE 4: Speaking up on its own
- [x] 4.1 `src/main/services/proactive.ts`: triggers ONLY (watchers, reminders, finished/stuck Zyp task, visible error dialog/failed build in enabled app); modes `off` | `important` (default) | `helpful`; max 3/hr rate limit; suppressed during calls/fullscreen/typing; `"abhi nahi"` snoozes & learns from dismissals; offer, never act

## STAGE 5: Interrupt and redirect
- [x] 5.1 Mid-task redirect (`"nahi, doosra wala"`, `"pehle ye karo"`, `"wait"` / pause & resume prior goal) keeping completed steps safely in `AgentLoop` + `AgentSessionManager`

## STAGE 6: Wiring and UI
- [x] 6.1 Awareness switch & indicator on `FloatingBar` (orb + bar), minimal **Awareness** section in Settings (on/off, exclusions, speak-up level, watchers, `"What did you see/send?"`), IPC + preload + fallback, Capabilities & docs (`docs/AWARENESS.md`, `docs/MANUAL_QA.md`, `README.md`) — NO college site

## TESTS
- [x] T1 `test/unit/phase7Awareness.test.ts`: 0 model calls on local events, unchanged screen sends nothing, excluded windows (password/bank/incognito/gov login) never read/OCR'd/sent, prompt-injection framing, watchers fire once & survive restart, proactive 3/hr cap & dismissal learning, mid-task redirect keeps completed steps, `"ye"`/`"isko"`/`"yahan"` screen resolution

## FINAL: Live End-to-End Test (2 consecutive clean passes)
- [x] F1 `scripts/e2e-phase7.mjs` scenarios (a)–(i) x 2 consecutive clean passes (`p7-run1` 10/10, `p7-run2` 10/10), measured CPU/memory over observation run, `.agent/e2e/REPORT.md`, `.agent/NEEDS_USER.md`, recreated `.agent/DONE`
