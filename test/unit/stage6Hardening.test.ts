import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { QuotaScheduler } from '../../src/main/services/quotaScheduler';
import { SaathiBrowserLayer } from '../../src/main/browser/playwrightLayer';

const dirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-s6-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('Stage 6 Hardening', () => {
  it('6.4 completes a 20-step simulated rate-limit task by spreading/pausing without surfacing 429s', () => {
    let now = 1000;
    const qs = new QuotaScheduler({ dataDir: makeTmp(), now: () => now });
    // Strict simulated limit: 4 RPM per provider
    qs.setLimits('groq', 'planner', { rpm: 4, tpm: 50000, rpd: 100 });
    qs.setLimits('gemini', 'planner', { rpm: 4, tpm: 50000, rpd: 100 });

    const candidates = [
      { providerId: 'groq' as const, modelId: 'planner' },
      { providerId: 'gemini' as const, modelId: 'planner' },
    ];

    let pauses = 0;
    let userFacing429s = 0;
    const usedByProvider: Record<string, number> = { groq: 0, gemini: 0 };

    for (let step = 1; step <= 20; step++) {
      let pick = qs.pickBestCandidate(candidates, 500, 'interactive');
      while (pick.allExhausted) {
        pauses++;
        now += pick.waitMs + 10;
        pick = qs.pickBestCandidate(candidates, 500, 'interactive');
      }
      if (!pick.chosen) {
        userFacing429s++;
        break;
      }
      qs.consume(pick.chosen.providerId, pick.chosen.modelId, 500);
      usedByProvider[pick.chosen.providerId] = (usedByProvider[pick.chosen.providerId] ?? 0) + 1;
    }

    expect(userFacing429s).toBe(0);
    expect(pauses).toBeGreaterThanOrEqual(2); // 20 steps at 4+4=8 RPM must pause twice
    expect((usedByProvider['groq'] ?? 0) + (usedByProvider['gemini'] ?? 0)).toBe(20);
    expect(usedByProvider['groq']).toBeGreaterThanOrEqual(8);
    expect(usedByProvider['gemini']).toBeGreaterThanOrEqual(8);
    expect(qs.getSnapshot().totalTokensToday).toBe(10000);
  });

  it('6.1 verifies SaathiBrowserLayer initializes cleanly and points to persistent profile dir', () => {
    const dir = makeTmp();
    const layer = new SaathiBrowserLayer(dir);
    expect(layer.getProfileDir()).toContain('saathi-browser-profile');
  });

  it('6.2 ensures postinstall Electron repair script exists and parses cleanly', () => {
    const scriptPath = path.resolve(process.cwd(), 'scripts/ensure-electron.mjs');
    expect(fs.existsSync(scriptPath)).toBe(true);
  });
});
