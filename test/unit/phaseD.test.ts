import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoderService, validateCoderCommand } from '../../src/main/coder/coderService';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('Phase D Coder Service', () => {
  it('allows safe commands and blocks unknown binaries & unconfirmed network installs', () => {
    expect(validateCoderCommand('node', ['--version']).ok).toBe(true);
    expect(validateCoderCommand('powershell', ['-Command', 'ls']).ok).toBe(false);
    expect(validateCoderCommand('npm', ['install', 'evil-pkg']).ok).toBe(false);
    expect(validateCoderCommand('npm', ['install', 'safe-pkg'], true).ok).toBe(true);
  });

  it('refuses workspaces and path traversal outside approved folders', () => {
    const approved = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-coder-ok-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-coder-no-'));
    dirs.push(approved, outside);

    const svc = new CoderService([approved]);
    expect(() => svc.writeFile(outside, 'a.txt', 'nope')).toThrow(/outside approved folders/i);
    expect(() => svc.writeFile(approved, '../escape.txt', 'nope')).toThrow(/escapes workspace/i);
  });

  it('creates git checkpoint, fixes seeded bug via patch loop, shows diff, and reverts cleanly', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-coder-fix-'));
    dirs.push(ws);

    fs.writeFileSync(path.join(ws, 'math.js'), 'exports.add = (a, b) => a - b;\n', 'utf8');
    fs.writeFileSync(
      path.join(ws, 'test.js'),
      "const assert = require('node:assert'); const { add } = require('./math'); assert.strictEqual(add(2, 3), 5);\n",
      'utf8',
    );

    const svc = new CoderService([ws]);
    const res = await svc.runFixLoop({
      workspaceDir: ws,
      testBinary: 'node',
      testArgs: ['test.js'],
      proposePatch: async (iter) => {
        if (iter === 1) {
          return {
            relativePath: 'math.js',
            content: 'exports.add = (a, b) => a + b;\n',
          };
        }
        return null;
      },
    });

    expect(res.fixed).toBe(true);
    expect(res.iterations).toBe(2);
    expect(res.diff).toContain('a + b');
    expect(res.checkpointRef).toBeDefined();

    await svc.revertToCheckpoint(ws, res.checkpointRef!);
    expect(fs.readFileSync(path.join(ws, 'math.js'), 'utf8')).toContain('a - b');
  });
});
