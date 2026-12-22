import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
  fix?: string;
}

function checkNode(): CheckResult {
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  return {
    name: 'Node.js >= 22',
    ok: major >= 22,
    detail: `v${process.versions.node}`,
    fix: major < 22 ? 'Install Node.js 22+ from https://nodejs.org' : undefined,
  };
}

function checkEnvKeys(): CheckResult {
  const keys = ['GROQ_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY'];
  const present = keys.filter((k) => Boolean(process.env[k]?.trim()));
  return {
    name: 'API keys in environment',
    ok: true,
    detail:
      present.length > 0
        ? `Found: ${present.join(', ')}`
        : 'None set (app will run with built-in Mock provider)',
    fix:
      present.length === 0
        ? 'Copy .env.example to .env and add GROQ_API_KEY and/or GEMINI_API_KEY (or add in UI Connections page).'
        : undefined,
  };
}

function checkConfigFile(): CheckResult {
  const cfgPath = path.join(process.cwd(), 'config', 'providers.default.json');
  const exists = fs.existsSync(cfgPath);
  return {
    name: 'Default provider config',
    ok: exists,
    detail: exists ? cfgPath : 'Missing config/providers.default.json',
    fix: exists ? undefined : 'Restore config/providers.default.json from git.',
  };
}

function checkPlatformPermissions(): CheckResult {
  const platform = os.platform();
  if (platform === 'win32') {
    return {
      name: 'Platform desktop driver',
      ok: true,
      detail: 'Windows (PowerShell/Win32 user32 + UIAutomation + Electron desktopCapturer)',
      fix: 'Ensure Microphone access is enabled in Windows Settings -> Privacy & security -> Microphone.',
    };
  }
  if (platform === 'darwin') {
    return {
      name: 'Platform desktop driver',
      ok: true,
      detail: 'macOS (osascript/CoreGraphics + Electron desktopCapturer)',
      fix: 'Enable Microphone, Screen Recording, and Accessibility in System Settings -> Privacy & Security.',
    };
  }
  return {
    name: 'Platform desktop driver',
    ok: true,
    detail: `${platform} (stub/mock driver; real desktop automation targets Windows/macOS)`,
  };
}

function checkVoskModel(): CheckResult {
  const appData =
    process.env['APPDATA'] ??
    path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config');
  const voskDir = path.join(appData, 'saathi', 'models', 'vosk');
  const exists = fs.existsSync(voskDir);
  return {
    name: 'Optional Vosk wake model',
    ok: true,
    detail: exists ? `Found at ${voskDir}` : `Not installed (will fall back to PTT Ctrl+Alt+Space & typed bar Ctrl+Space)`,
    fix: exists
      ? undefined
      : `Download vosk-model-small-en-in-0.4 or vosk-model-small-hi-0.22 to ${voskDir} for offline wake word.`,
  };
}

async function checkOllama(): Promise<CheckResult> {
  const baseUrl = process.env['OLLAMA_BASE_URL'] ?? 'http://localhost:11434';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    return {
      name: 'Local Ollama (optional offline fallback)',
      ok: true,
      detail: res.ok ? `Reachable at ${baseUrl}` : `Responded HTTP ${res.status} at ${baseUrl}`,
    };
  } catch {
    return {
      name: 'Local Ollama (optional offline fallback)',
      ok: true,
      detail: `Not running at ${baseUrl} (optional)`,
      fix: 'Install Ollama from https://ollama.com and run `ollama serve` for offline LLM fallback.',
    };
  }
}

function checkElectronBinary(): CheckResult {
  const rel =
    process.platform === 'win32'
      ? path.join('node_modules', 'electron', 'dist', 'electron.exe')
      : process.platform === 'darwin'
        ? path.join('node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
        : path.join('node_modules', 'electron', 'dist', 'electron');
  const full = path.join(process.cwd(), rel);
  const ok = fs.existsSync(full);
  return {
    name: 'Electron binary present',
    ok,
    detail: ok ? full : `Missing ${rel}`,
    fix: ok
      ? process.platform === 'win32'
        ? 'If Defender flags electron.exe or unpacked Saathi.exe, add this project folder to Windows Security exclusions.'
        : undefined
      : 'Run `npm run ensure:electron` to extract or repair Electron from cache.',
  };
}

async function main(): Promise<void> {
  const checks: CheckResult[] = [
    checkNode(),
    checkElectronBinary(),
    checkConfigFile(),
    checkEnvKeys(),
    checkPlatformPermissions(),
    checkVoskModel(),
    await checkOllama(),
  ];

  console.log('\nSaathi Doctor Report');
  console.log('====================');
  let failed = false;
  for (const c of checks) {
    const icon = c.ok ? '[OK]' : '[FAIL]';
    console.log(`${icon} ${c.name}: ${c.detail}`);
    if (c.fix) {
      console.log(`     Fix: ${c.fix}`);
    }
    if (!c.ok) failed = true;
  }
  console.log('');
  process.exit(failed ? 1 : 0);
}

void main();
