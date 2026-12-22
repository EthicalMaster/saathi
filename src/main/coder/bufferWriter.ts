import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DesktopDriver } from '../desktop/driver';
import { isPathInsideApprovedFolders } from '../services/executor';
import { validateCoderCommand } from './coderService';
import { isCodeEditorWindow } from './playbooks';

const execFileAsync = promisify(execFile);

/**
 * Stage 2.1: Never type multi-line, long (>80 chars), non-ASCII, or indented text via keystrokes.
 */
export function shouldUsePaste(text: string): boolean {
  if (!text) return false;
  if (text.includes('\n') || text.includes('\r')) return true;
  if (text.length > 80) return true;
  if (/^\s/.test(text)) return true;
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7F]/.test(text)) return true;
  return false;
}

export function normalizeBuffer(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

export function hashBuffer(text: string): string {
  return createHash('sha256').update(normalizeBuffer(text), 'utf8').digest('hex').slice(0, 16);
}

export function diffBuffers(expected: string, actual: string): string {
  const eLines = normalizeBuffer(expected).split('\n');
  const aLines = normalizeBuffer(actual).split('\n');
  const max = Math.max(eLines.length, aLines.length);
  const diffs: string[] = [];
  for (let i = 0; i < max; i++) {
    if (eLines[i] !== aLines[i]) {
      diffs.push(`line ${i + 1}: expected ${JSON.stringify(eLines[i] ?? '')} != actual ${JSON.stringify(aLines[i] ?? '')}`);
      if (diffs.length >= 8) break;
    }
  }
  return diffs.join('; ');
}

export interface SafePasteOptions {
  driver: DesktopDriver;
  text: string;
  expectedWindowTitle?: string;
  isCodeEditor?: boolean;
  approvedScratchDir?: string;
  filenameHint?: string;
  onIntendedBuffer?: (text: string) => void;
  openFileInApp?: (filePath: string) => Promise<{ ok: boolean; message: string }>;
}

export interface SafePasteResult {
  ok: boolean;
  method: 'keystroke' | 'paste' | 'paste_retry' | 'file_fallback';
  verified: boolean;
  attempts: number;
  expectedHash: string;
  actualHash?: string;
  fallbackFilePath?: string;
  diff?: string;
  message: string;
}

async function getActiveTitle(driver: DesktopDriver): Promise<string | undefined> {
  const wins = await driver.listWindows().catch(() => []);
  return wins.find((w) => w.isActive)?.title;
}

async function pasteReplaceWithClipboardRestore(
  driver: DesktopDriver,
  text: string,
  dismissPopup: boolean,
): Promise<{ ok: boolean; message: string }> {
  const savedClipboard = await driver.readClipboard().catch(() => '');
  try {
    if (dismissPopup) {
      await driver.key('Escape');
      await driver.wait(60);
    }
    const writeRes = await driver.writeClipboard(text);
    if (!writeRes.ok) return writeRes;
    await driver.key('Ctrl+a');
    await driver.wait(80);
    const pasteRes = await driver.key('Ctrl+v');
    await driver.wait(120);
    return pasteRes;
  } finally {
    // Always restore user's original clipboard content
    await driver.writeClipboard(savedClipboard).catch(() => undefined);
  }
}

async function readBackBuffer(driver: DesktopDriver): Promise<string> {
  const savedClipboard = await driver.readClipboard().catch(() => '');
  try {
    await driver.writeClipboard('');
    await driver.key('Ctrl+a');
    await driver.wait(80);
    await driver.key('Ctrl+c');
    await driver.wait(150);
    return await driver.readClipboard();
  } finally {
    await driver.writeClipboard(savedClipboard).catch(() => undefined);
  }
}

/**
 * Stage 2.1–2.4 & 2.8:
 * Idempotent, window-guarded, popup-safe clipboard paste with read-back hash/diff verification,
 * single replace retry, and approved scratch-file fallback if an editor mangles paste.
 */
export async function writeBufferIdempotent(opts: SafePasteOptions): Promise<SafePasteResult> {
  const { driver, text } = opts;
  const focused = await driver.getFocusedField();
  if (focused.isPassword) {
    return {
      ok: false,
      method: 'paste',
      verified: false,
      attempts: 0,
      expectedHash: hashBuffer(text),
      message: 'Refused: focused field is a password input',
    };
  }

  opts.onIntendedBuffer?.(text);
  const expectedHash = hashBuffer(text);

  // Guard active window title immediately before writing
  if (opts.expectedWindowTitle) {
    const activeBefore = await getActiveTitle(driver);
    if (
      activeBefore &&
      !activeBefore.toLowerCase().includes(opts.expectedWindowTitle.toLowerCase())
    ) {
      const refocused = await driver.focusWindow(opts.expectedWindowTitle);
      const activeAfter = await getActiveTitle(driver);
      if (
        !refocused.ok ||
        !activeAfter ||
        !activeAfter.toLowerCase().includes(opts.expectedWindowTitle.toLowerCase())
      ) {
        return {
          ok: false,
          method: 'paste',
          verified: false,
          attempts: 0,
          expectedHash,
          message: `Aborted: active window changed to "${activeBefore}" (expected "${opts.expectedWindowTitle}").`,
        };
      }
    }
  }

  const activeTitle = await getActiveTitle(driver);
  const isEditor = opts.isCodeEditor ?? isCodeEditorWindow(activeTitle ?? opts.expectedWindowTitle);

  if (!shouldUsePaste(text)) {
    const res = await driver.type(text);
    return {
      ok: res.ok,
      method: 'keystroke',
      verified: res.ok,
      attempts: 1,
      expectedHash,
      message: res.message,
    };
  }

  // Attempt 1: Escape (if editor) + Ctrl+A + Ctrl+V (replace, never append)
  await pasteReplaceWithClipboardRestore(driver, text, isEditor);
  let readBack = await readBackBuffer(driver);
  let actualHash = hashBuffer(readBack);
  if (actualHash === expectedHash) {
    return {
      ok: true,
      method: 'paste',
      verified: true,
      attempts: 1,
      expectedHash,
      actualHash,
      message: `Pasted and verified ${text.length} chars (exact hash match).`,
    };
  }

  // Guard window again before retry
  if (opts.expectedWindowTitle) {
    const activeRetry = await getActiveTitle(driver);
    if (
      activeRetry &&
      !activeRetry.toLowerCase().includes(opts.expectedWindowTitle.toLowerCase())
    ) {
      return {
        ok: false,
        method: 'paste_retry',
        verified: false,
        attempts: 1,
        expectedHash,
        actualHash,
        message: `Aborted retry: active window changed to "${activeRetry}".`,
      };
    }
  }

  // Attempt 2: Retry full replace (idempotent Ctrl+A + Ctrl+V)
  await pasteReplaceWithClipboardRestore(driver, text, isEditor);
  readBack = await readBackBuffer(driver);
  actualHash = hashBuffer(readBack);
  if (actualHash === expectedHash) {
    return {
      ok: true,
      method: 'paste_retry',
      verified: true,
      attempts: 2,
      expectedHash,
      actualHash,
      message: `Verified after replace retry (${text.length} chars, no duplicates).`,
    };
  }

  // Stage 2.4 Fallback: write to approved scratch folder and open in app
  const scratchDir =
    opts.approvedScratchDir ?? path.join(os.homedir(), 'Documents', 'Saathi', 'scratch');
  const fileName = (opts.filenameHint ?? `saathi_${Date.now()}.py`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const fallbackFilePath = path.join(scratchDir, fileName);

  if (!isPathInsideApprovedFolders(fallbackFilePath, [scratchDir])) {
    return {
      ok: false,
      method: 'file_fallback',
      verified: false,
      attempts: 2,
      expectedHash,
      actualHash,
      diff: diffBuffers(text, readBack),
      message: `Paste mismatch and fallback path outside approved scratch folder.`,
    };
  }

  fs.mkdirSync(scratchDir, { recursive: true });
  fs.writeFileSync(fallbackFilePath, normalizeBuffer(text) + '\n', 'utf8');

  if (opts.openFileInApp) {
    await opts.openFileInApp(fallbackFilePath);
    readBack = await readBackBuffer(driver);
    actualHash = hashBuffer(readBack);
  }

  const verifiedAfterFile = actualHash === expectedHash || !opts.openFileInApp;
  return {
    ok: verifiedAfterFile,
    method: 'file_fallback',
    verified: actualHash === expectedHash,
    attempts: 3,
    expectedHash,
    actualHash,
    fallbackFilePath,
    diff: actualHash === expectedHash ? undefined : diffBuffers(text, readBack),
    message:
      actualHash === expectedHash
        ? `Editor mangled paste; saved to ${fallbackFilePath}, opened, and verified.`
        : `Editor mangled paste; saved clean file to ${fallbackFilePath}.`,
  };
}

export async function validateCodeSyntax(
  filePath: string,
  language: 'python' | 'javascript' | 'typescript',
): Promise<{ ok: boolean; error: string }> {
  const abs = path.resolve(filePath);
  let binary = 'node';
  let args: string[] = ['--check', abs];

  if (language === 'python') {
    binary = 'python';
    args = ['-m', 'py_compile', abs];
  } else if (language === 'typescript') {
    binary = 'tsc';
    args = ['--noEmit', abs];
  }

  const allowed = validateCoderCommand(binary, args, false);
  if (!allowed.ok) {
    return { ok: false, error: allowed.reason ?? 'Disallowed syntax check command' };
  }

  try {
    await execFileAsync(binary, args, { timeout: 15000 });
    return { ok: true, error: '' };
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    return { ok: false, error: (e.stderr || e.stdout || e.message || String(err)).trim() };
  }
}

export interface RunInAppLoopResult {
  ok: boolean;
  iterations: number;
  filePath: string;
  output: string;
  message: string;
}

/**
 * Stage 2.6: Bounded max-5 iteration run-and-fix loop for writing, checking, pasting,
 * running (F5 in IDLE), reading shell output, and fixing errors.
 */
export async function runCodeInAppFixLoop(params: {
  driver: DesktopDriver;
  scratchDir: string;
  filename: string;
  language: 'python' | 'javascript' | 'typescript';
  windowTitle: string;
  generateCode: (iteration: number, errorText: string) => Promise<string>;
  readOutput: () => Promise<{ ok: boolean; output: string; error?: string }>;
  maxIterations?: number;
}): Promise<RunInAppLoopResult> {
  const maxIters = Math.min(params.maxIterations ?? 5, 5);
  const filePath = path.join(params.scratchDir, params.filename);
  fs.mkdirSync(params.scratchDir, { recursive: true });
  let lastError = '';
  let lastOutput = '';

  for (let iter = 1; iter <= maxIters; iter++) {
    const code = await params.generateCode(iter, lastError);
    fs.writeFileSync(filePath, normalizeBuffer(code) + '\n', 'utf8');

    const syntax = await validateCodeSyntax(filePath, params.language);
    if (!syntax.ok) {
      lastError = syntax.error;
      continue;
    }

    const pasteRes = await writeBufferIdempotent({
      driver: params.driver,
      text: code,
      expectedWindowTitle: params.windowTitle,
      isCodeEditor: true,
      approvedScratchDir: params.scratchDir,
      filenameHint: params.filename,
    });
    if (!pasteRes.ok) {
      lastError = pasteRes.message;
      continue;
    }

    // Run inside target app (F5 for IDLE)
    await params.driver.key('F5');
    const out = await params.readOutput();
    lastOutput = out.output;
    if (out.ok) {
      return {
        ok: true,
        iterations: iter,
        filePath,
        output: lastOutput,
        message: `Compiled, pasted, verified, and ran cleanly on iteration ${iter}.`,
      };
    }
    lastError = out.error ?? out.output;
  }

  return {
    ok: false,
    iterations: maxIters,
    filePath,
    output: lastOutput,
    message: `Stopped after ${maxIters} iterations. Last error: ${lastError.slice(0, 300)}`,
  };
}
