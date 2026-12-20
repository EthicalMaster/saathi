export interface ResolvedApp {
  kind: 'url' | 'app';
  target: string;
  label: string;
}

const APP_ALIASES: Record<string, ResolvedApp> = {
  notepad: { kind: 'app', target: 'notepad.exe', label: 'Notepad' },
  calculator: { kind: 'app', target: 'calc.exe', label: 'Calculator' },
  calc: { kind: 'app', target: 'calc.exe', label: 'Calculator' },
  paint: { kind: 'app', target: 'mspaint.exe', label: 'Paint' },
  explorer: { kind: 'app', target: 'explorer.exe', label: 'File Explorer' },
  'file explorer': { kind: 'app', target: 'explorer.exe', label: 'File Explorer' },
  chrome: { kind: 'app', target: 'chrome', label: 'Google Chrome' },
  'google chrome': { kind: 'app', target: 'chrome', label: 'Google Chrome' },
  edge: { kind: 'app', target: 'msedge', label: 'Microsoft Edge' },
  firefox: { kind: 'app', target: 'firefox', label: 'Firefox' },
  vscode: { kind: 'app', target: 'code', label: 'VS Code' },
  'vs code': { kind: 'app', target: 'code', label: 'VS Code' },
  youtube: { kind: 'url', target: 'https://www.youtube.com', label: 'YouTube' },
  google: { kind: 'url', target: 'https://www.google.com', label: 'Google' },
  gmail: { kind: 'url', target: 'https://mail.google.com', label: 'Gmail' },
  whatsapp: { kind: 'url', target: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  spotify: { kind: 'url', target: 'https://open.spotify.com', label: 'Spotify' },
  github: { kind: 'url', target: 'https://github.com', label: 'GitHub' },
};

const MAC_APP_OVERRIDES: Record<string, string> = {
  'notepad.exe': 'TextEdit',
  'calc.exe': 'Calculator',
  'explorer.exe': 'Finder',
  chrome: 'Google Chrome',
  msedge: 'Microsoft Edge',
  code: 'Visual Studio Code',
};

export function resolveApp(name: string, platform: NodeJS.Platform = process.platform): ResolvedApp {
  const key = name.trim().toLowerCase();
  const alias = APP_ALIASES[key];
  if (alias) {
    if (alias.kind === 'app' && platform === 'darwin') {
      return {
        ...alias,
        target: MAC_APP_OVERRIDES[alias.target] ?? alias.label,
      };
    }
    return alias;
  }
  return {
    kind: 'app',
    target: name.trim(),
    label: name.trim(),
  };
}

const APP_PROCESS_ALIASES: Record<string, string[]> = {
  notepad: ['notepad'],
  calculator: ['calculatorapp', 'calculator', 'calc', 'applicationframehost'],
  calc: ['calculatorapp', 'calculator', 'calc', 'applicationframehost'],
  paint: ['mspaint'],
  explorer: ['explorer'],
  'file explorer': ['explorer'],
  chrome: ['chrome'],
  'google chrome': ['chrome'],
  edge: ['msedge'],
  'microsoft edge': ['msedge'],
  firefox: ['firefox'],
  vscode: ['code'],
  'vs code': ['code'],
  browser: ['msedge', 'chrome', 'firefox', 'brave'],
  youtube: ['msedge', 'chrome', 'firefox', 'brave'],
  gmail: ['msedge', 'chrome', 'firefox', 'brave'],
  whatsapp: ['whatsapp', 'msedge', 'chrome'],
  spotify: ['spotify', 'msedge', 'chrome'],
  github: ['msedge', 'chrome', 'firefox', 'brave'],
};

/**
 * Resolve friendly app name to candidate process/title match terms for graceful closing.
 */
export function resolveCloseTargets(name: string): {
  processNames: string[];
  titleHints: string[];
} {
  const key = name.trim().toLowerCase();
  const processNames = APP_PROCESS_ALIASES[key] ?? [key.replace(/\.exe$/i, '')];
  const titleHints = [key];
  if (key === 'calc') titleHints.push('calculator');
  if (key === 'vscode') titleHints.push('visual studio code');
  if (key === 'vs code') titleHints.push('visual studio code');
  if (key === 'youtube') titleHints.push('youtube');
  if (key === 'gmail') titleHints.push('gmail');
  if (key === 'chrome') titleHints.push('google chrome');
  if (key === 'edge') titleHints.push('microsoft edge');
  return { processNames, titleHints };
}

export function validateSafeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const withScheme = hasScheme ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsafe URL protocol blocked: ${parsed.protocol}`);
  }
  return parsed.toString();
}
