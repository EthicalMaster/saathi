import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchRuleIntent } from '../../src/main/agent/intentRouter';
import { SandboxedFileService } from '../../src/main/services/fileSandbox';
import { calculateExpression, RoutineStore } from '../../src/main/services/utilities';

const dirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-pb-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('Phase B Operator Capabilities', () => {
  it.each([
    ['notepad band karo', 'close_app'],
    ['volume badhao', 'volume_up'],
    ['chrome ka tab band karo', 'close_tab'],
    ['youtube pe lofi chalao', 'youtube_search_play'],
    ['sab kuch minimize karo', 'show_desktop'],
  ])('matches Hinglish command "%s" -> %s', (cmd, tool) => {
    expect(matchRuleIntent(cmd)?.tool.name).toBe(tool);
  });

  it('SandboxedFileService allows approved folders, blocks outside, and recycles safely', async () => {
    const approved = tmp();
    const recycleFn = vi.fn(async () => undefined);
    const svc = new SandboxedFileService({ approvedFolders: [approved], recycleFn });

    const f1 = path.join(approved, 'note.txt');
    const f2 = path.join(approved, 'moved.txt');
    svc.writeText(f1, 'namaste');
    expect(svc.readText(f1)).toBe('namaste');
    expect(svc.list(approved).some((e) => e.name === 'note.txt')).toBe(true);
    svc.move(f1, f2);
    expect(svc.readText(f2)).toBe('namaste');

    await svc.deleteToRecycleBin(f2);
    expect(recycleFn).toHaveBeenCalledWith(path.resolve(f2));

    expect(() => svc.readText('C:\\Windows\\System32\\drivers\\etc\\hosts')).toThrow(
      /outside approved folders/i,
    );
  });

  it('calculateExpression evaluates arithmetic safely without eval', () => {
    expect(calculateExpression('25 * 4')).toBe(100);
    expect(calculateExpression('(10 + 5) * 2 - 4 / 2')).toBe(28);
    expect(calculateExpression('2 ^ 8')).toBe(256);
    expect(() => calculateExpression('process.exit(1)')).toThrow(/Invalid math expression/i);
    expect(() => calculateExpression('1 / 0')).toThrow(/Division by zero/i);
  });

  it('RoutineStore saves, finds by voice trigger, lists, and deletes routines', () => {
    const dir = tmp();
    const store = new RoutineStore(dir);
    const r = store.save('Morning Routine', 'good morning', {
      goal: 'Open workspace',
      steps: [{ op: 'tool', tool: 'open_app', args: { name: 'notepad' }, onFailure: 'skip' }],
      maxWallTimeMs: 30000,
    });
    expect(store.list()).toHaveLength(1);
    expect(store.findByPhrase('Good Morning Saathi')?.id).toBe(r.id);
    expect(store.remove(r.id)).toBe(true);
    expect(store.list()).toHaveLength(0);
  });
});
