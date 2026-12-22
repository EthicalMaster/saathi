/**
 * Stage 6.2: Verify and repair node_modules/electron/dist/electron.exe & path.txt.
 * Handles the Node 24 extract-zip quirk documented in .agent/BLOCKERS.md (B001)
 * by extracting the cached Electron zip via PowerShell Expand-Archive on Windows.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const electronDir = path.resolve(process.cwd(), 'node_modules', 'electron');
const pathTxt = path.join(electronDir, 'path.txt');
const binaryRel = process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron';
const exePath = path.join(electronDir, 'dist', binaryRel);

if (fs.existsSync(exePath) && fs.existsSync(pathTxt)) {
  console.log(`[ensure-electron] OK: ${exePath}`);
  process.exit(0);
}

console.log('[ensure-electron] Electron binary or path.txt missing; attempting repair...');

if (process.platform === 'win32') {
  const pkg = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf8'));
  const cacheRoot = path.join(os.homedir(), 'AppData', 'Local', 'electron', 'Cache');
  let foundZip = '';
  if (fs.existsSync(cacheRoot)) {
    const needle = `electron-v${pkg.version}-win32-${process.arch}.zip`;
    for (const sub of fs.readdirSync(cacheRoot)) {
      const candidate = path.join(cacheRoot, sub, needle);
      if (fs.existsSync(candidate)) {
        foundZip = candidate;
        break;
      }
    }
  }
  if (foundZip) {
    console.log(`[ensure-electron] Extracting cached zip: ${foundZip}`);
    const distDir = path.join(electronDir, 'dist');
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Remove-Item -Recurse -Force '${distDir}' -ErrorAction SilentlyContinue; Expand-Archive -Path '${foundZip}' -DestinationPath '${distDir}' -Force; Set-Content -Path '${pathTxt}' -Value '${binaryRel}' -NoNewline`,
      ],
      { stdio: 'inherit' },
    );
    if (fs.existsSync(exePath)) {
      console.log(`[ensure-electron] Repaired cleanly: ${exePath}`);
      process.exit(0);
    }
  }
}

console.log('[ensure-electron] Running node node_modules/electron/install.js fallback...');
execFileSync('node', [path.join(electronDir, 'install.js')], { stdio: 'inherit' });
if (!fs.existsSync(exePath)) {
  console.error('[ensure-electron] WARNING: Electron binary still missing. See .agent/BLOCKERS.md B001.');
  process.exit(1);
}
console.log(`[ensure-electron] Installed cleanly: ${exePath}`);
