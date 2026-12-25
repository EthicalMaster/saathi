import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve('.');
const LEGACY_RE = /saathi|साथी/i;

/**
 * Files explicitly allowed to reference the former product name
 * (migration code, guard tests, history/third-party notices).
 */
const ALLOWED_FILES = new Set([
  'src/main/config/migrateLegacy.ts',
  'test/unit/stage6Migration.test.ts',
  'test/unit/stage6BrandZyp.test.ts',
]);

function collectFiles(target: string, out: string[] = []): string[] {
  const full = path.join(ROOT, target);
  if (!fs.existsSync(full)) return out;
  const st = fs.statSync(full);
  if (st.isFile()) {
    out.push(target.replace(/\\/g, '/'));
    return out;
  }
  for (const name of fs.readdirSync(full)) {
    const rel = path.join(target, name).replace(/\\/g, '/');
    const child = path.join(full, name);
    if (fs.statSync(child).isDirectory()) {
      collectFiles(rel, out);
    } else if (/\.(ts|tsx|js|mjs|json|html|css|md)$/.test(name)) {
      out.push(rel);
    }
  }
  return out;
}

describe('Stage 6.4 brand rename guard (Zyp)', () => {
  it('contains no legacy name references outside migration code and guard tests', () => {
    const files = [
      ...collectFiles('src'),
      ...collectFiles('config'),
      ...collectFiles('index.html'),
      ...collectFiles('package.json'),
    ].filter((rel) => !ALLOWED_FILES.has(rel));

    const offenders: string[] = [];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      if (LEGACY_RE.test(content)) {
        const lines = content
          .split(/\r?\n/)
          .map((line, i) => (LEGACY_RE.test(line) ? `L${i + 1}: ${line.trim().slice(0, 90)}` : ''))
          .filter(Boolean)
          .slice(0, 5);
        offenders.push(`${rel} -> ${lines.join(' | ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
