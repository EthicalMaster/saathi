# Blockers & Workarounds

## B001: `npm install-scripts` & `extract-zip` on Node 24 left `node_modules/electron/dist/electron.exe` missing after `npm ci`
- **Impact**: After `npm ci`, `node_modules/electron/dist/` contained only `locales/` and `path.txt` was missing (`node node_modules/electron/install.js` exited `0` silently on Node 24 when `extract-zip` returned early).
- **Workaround / Fix**: Extract the cached Electron zip directly via PowerShell `Expand-Archive` into `node_modules\electron\dist` and write `electron.exe` to `node_modules\electron\path.txt` (verified: `electron.exe` present, version `35.0.0`). On Node 22 LTS (used by CI), `install.js` extracts cleanly.

## B002: `npm run package:win` failed extracting `winCodeSign-2.6.0.7z` macOS symlinks (non-admin Windows)
- **Status**: `release/win-unpacked/Saathi.exe` **did** build successfully (Electron 35.0.0 x64 downloaded and packaged).
- **Exact error**: `ERROR: Cannot create symbolic link : A required privilege is not held by the client. : ...\winCodeSign\...\darwin\10.12\lib\libcrypto.dylib`
- **Workaround / Fix**: Either run in an elevated shell / enable Windows Developer Mode, or build unsigned locally with:
  ```bash
  npm run package:win:unsigned
  ```
  (GitHub Actions CI `windows-latest` runners have Developer Mode/privileges enabled.)
