import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  hashBuffer,
  normalizeBuffer,
  shouldUsePaste,
  writeBufferIdempotent,
} from '../../src/main/coder/bufferWriter';
import { loadPlaybookForWindow } from '../../src/main/coder/playbooks';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { buildPowerShellWriteClipboardScript } from '../../src/main/desktop/realDriver';

const dirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-s2-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

const TIC_TAC_TOE = fs.readFileSync(
  path.resolve(process.cwd(), 'test/fixtures/code/tic_tac_toe.py'),
  'utf8',
);

describe('Stage 2 Code-Writing Reliability', () => {
  it('detects paste triggers for multi-line, >80 chars, non-ASCII, and leading whitespace', () => {
    expect(shouldUsePaste('hello')).toBe(false);
    expect(shouldUsePaste('line1\nline2')).toBe(true);
    expect(shouldUsePaste('a'.repeat(81))).toBe(true);
    expect(shouldUsePaste('    indented')).toBe(true);
    expect(shouldUsePaste('नमस्ते')).toBe(true);
  });

  it('reproduces the staircase bug with raw keystrokes into an auto-indenting editor', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');
    driver.setSimulateAutoIndent(true);

    // Old broken path: raw keystrokes into auto-indenting editor
    await driver.type(TIC_TAC_TOE);
    const broken = driver.getTypedBuffer();
    expect(hashBuffer(broken)).not.toBe(hashBuffer(TIC_TAC_TOE));
    // Prove compounding staircase indentation (8+ spaces where fixture has 4)
    expect(broken).toContain('        print(f"');
  });

  it('fixes the bug with idempotent clipboard paste, Escape popup dismissal, clipboard restore, and exact read-back', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');
    driver.setSimulateAutoIndent(true);
    driver.setSimulateAutocompletePopup(true);
    await driver.writeClipboard('USER_ORIGINAL_CLIPBOARD');

    let intended = '';
    const res = await writeBufferIdempotent({
      driver,
      text: TIC_TAC_TOE,
      expectedWindowTitle: 'Notepad',
      isCodeEditor: true,
      onIntendedBuffer: (t) => {
        intended = t;
      },
    });

    expect(res.ok).toBe(true);
    expect(res.verified).toBe(true);
    expect(res.method).toBe('paste');
    expect(intended).toBe(TIC_TAC_TOE);
    expect(hashBuffer(driver.getTypedBuffer())).toBe(hashBuffer(TIC_TAC_TOE));
    expect(await driver.readClipboard()).toBe('USER_ORIGINAL_CLIPBOARD');
    expect(driver.actions.some((a) => a.action === 'key' && a.args['combo'] === 'Escape')).toBe(true);

    // Forced second write replaces rather than duplicating!
    const res2 = await writeBufferIdempotent({
      driver,
      text: TIC_TAC_TOE,
      expectedWindowTitle: 'Notepad',
      isCodeEditor: true,
    });
    expect(res2.ok).toBe(true);
    expect(normalizeBuffer(driver.getTypedBuffer())).toBe(normalizeBuffer(TIC_TAC_TOE));
  });

  it('falls back to approved scratch file when editor mangles paste', async () => {
    const scratch = makeTmp();
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');
    driver.setSimulateMangledPaste(true);

    let openedPath = '';
    const res = await writeBufferIdempotent({
      driver,
      text: TIC_TAC_TOE,
      expectedWindowTitle: 'Notepad',
      isCodeEditor: true,
      approvedScratchDir: scratch,
      filenameHint: 'tic_tac_toe.py',
      openFileInApp: async (fp) => {
        openedPath = fp;
        driver.setSimulateMangledPaste(false);
        driver.setTypedBuffer(fs.readFileSync(fp, 'utf8'));
        return { ok: true, message: 'opened' };
      },
    });

    expect(res.ok).toBe(true);
    expect(res.method).toBe('file_fallback');
    expect(res.verified).toBe(true);
    expect(openedPath).toContain('tic_tac_toe.py');
    expect(fs.existsSync(openedPath)).toBe(true);
  });

  it('aborts paste immediately when active window changed and cannot be refocused', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');
    const res = await writeBufferIdempotent({
      driver,
      text: TIC_TAC_TOE,
      expectedWindowTitle: 'SomeOtherMissingWindow',
      isCodeEditor: true,
    });
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/Aborted/i);
    expect(driver.getTypedBuffer()).toBe('');
  });

  it('loads app playbooks only when active window title matches', () => {
    const idle = loadPlaybookForWindow('*Untitled - IDLE Shell 3.12*');
    expect(idle?.id).toBe('idle');
    expect(idle?.content).toContain('F5');
    expect(loadPlaybookForWindow('Visual Studio Code - index.ts')?.id).toBe('vscode');
    expect(loadPlaybookForWindow('Unknown Random App')).toBeNull();
  });

  it('builds safe PowerShell clipboard scripts for empty strings and multiline UTF-8 code', () => {
    expect(buildPowerShellWriteClipboardScript('')).toBe('Set-Clipboard -Value $null');
    const script = buildPowerShellWriteClipboardScript("print('नमस्ते')\n    return 1");
    expect(script).toContain('FromBase64String');
    expect(script).not.toContain('print(');
  });
});
