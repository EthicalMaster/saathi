# Saathi Backlog (Future Passes)

Read this file at the start of every future pass.

- Python optional sidecar (`pywinauto` + `mss`/`OpenCV` + `RapidOCR`) — only add if benchmarked measurements show a clear gain over Node/PowerShell + Windows built-in OCR.
- Full Google Drive OAuth backup flow for Memory once user supplies OAuth client credentials.
- Optional CDP attach to user's already-open browser (separate from Saathi's persistent Playwright profile).
- Native `@nut-tree-fork/nut-js` / `robotjs` optional backend if a user wants lower-latency pointer motion without PowerShell overhead.
- Local `whisper.cpp` offline STT fallback.
- Dedicated dependency-upgrade pass addressing `npm audit` items (`zod` v4 migration, `vite` 6.4.6+, `vitest` 3.2.7+, `electron` 35.7.5+ / major upgrade, `electron-builder` 26+, `image-size` via `pptxgenjs`).
- Wire Dashboard UI tabs/IPC for Phase 2 modules (`Capabilities`, `Quota`, `Routines`, `Settings > Workspaces`, `Memory` toggle/search/delete-all) on top of the tested main-process services.
- Real voice/desktop human sign-off items tracked in `docs/MANUAL_QA.md` and `.agent/NEEDS_USER.md`.
