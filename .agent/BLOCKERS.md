# Blockers & Workarounds

## B001: `npm install-scripts` blocked Electron & esbuild postinstall (npm 12 default policy)
- **Impact**: After `npm install` / `npm ci`, `node_modules/electron/dist/electron.exe` is not downloaded automatically.
- **Workaround / Fix**: Run:
  ```bash
  npm install-scripts approve electron esbuild
  node node_modules/electron/install.js
  ```
  Then `npm start` launches the Electron app normally.

## B002: `npm run package:win` failed extracting `winCodeSign-2.6.0.7z` macOS symlinks (non-admin Windows)
- **Status**: `release/win-unpacked/Saathi.exe` **did** build successfully (Electron 35.0.0 x64 downloaded and packaged).
- **Exact error**: `ERROR: Cannot create symbolic link : A required privilege is not held by the client. : ...\winCodeSign\...\darwin\10.12\lib\libcrypto.dylib`
- **Workaround / Fix**: Either run in an elevated shell / enable Windows Developer Mode, or build unsigned locally with:
  ```bash
  npm run package:win:unsigned
  ```
  (GitHub Actions CI `windows-latest` runners have Developer Mode/privileges enabled.)
