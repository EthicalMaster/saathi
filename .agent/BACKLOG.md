# Saathi Backlog (Future Passes)

Read this file at the start of every future pass.

- Python optional sidecar (`pywinauto` + `mss`/`OpenCV` + `RapidOCR`) — only add if benchmarked measurements show a clear gain over Node/PowerShell + Windows built-in OCR.
- Full Google Drive OAuth backup flow for Memory once user supplies OAuth client credentials.
- Optional CDP attach to user's already-open browser (separate from Saathi's persistent Playwright profile).
- Native `@nut-tree-fork/nut-js` / `robotjs` optional backend if a user wants lower-latency pointer motion without PowerShell overhead.
- Local `whisper.cpp` offline STT fallback.
- Real voice/desktop human sign-off items tracked in `docs/MANUAL_QA.md` and `.agent/NEEDS_USER.md`.
