import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Preload build artifact', () => {
  const preloadFile = path.resolve(process.cwd(), 'dist-electron/preload/index.js');

  it('exists in build output', () => {
    expect(fs.existsSync(preloadFile)).toBe(true);
  });

  it('exposes window.saathi bridge and contains no relative require() calls (sandbox-safe)', () => {
    const content = fs.readFileSync(preloadFile, 'utf8');
    expect(content).toContain('exposeInMainWorld');
    expect(content).toContain('"saathi"');
    expect(content).not.toMatch(/require\(\s*["']\.\.?\//);
  });
});
