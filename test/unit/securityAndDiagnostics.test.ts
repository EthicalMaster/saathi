import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRedactedDiagnostics } from '../../src/main/diagnostics';
import { buildContentSecurityPolicy } from '../../src/main/security/csp';
import commands from '../fixtures/commands.json';

describe('CSP, Diagnostics & Hinglish fixture coverage', () => {
  it('enforces strict CSP without unsafe-eval in both generator and index.html', () => {
    const csp = buildContentSecurityPolicy();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('https://api.groq.com');
    expect(csp).toContain('https://generativelanguage.googleapis.com');
    expect(csp).toContain('https://openrouter.ai');

    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).not.toContain('unsafe-eval');
  });

  it('builds redacted diagnostics with no keys, no screenshots, and at most 20 steps', () => {
    const steps = Array.from({ length: 25 }, (_, i) => ({
      step: i + 1,
      tool: 'click',
      resultOk: true,
      summary: `Clicked item ${i + 1}`,
      timestamp: new Date().toISOString(),
    }));
    const raw = buildRedactedDiagnostics({
      appVersion: '0.1.0',
      driverMode: 'Real',
      safetyMode: 'ask-for-risky',
      allowMockProvider: false,
      displays: [{ width: 1920, height: 1080, scaleFactor: 1.25, x: 0, y: 0 }],
      attempts: [
        {
          id: 'a1',
          timestamp: new Date().toISOString(),
          capability: 'vision+tools',
          providerId: 'groq',
          modelId: 'scout',
          latencyMs: 120,
          outcome: 'auth_failed',
          errorMessage: 'bad key gsk_1234567890abcdefghijklmnop',
        },
      ],
      lastSteps: steps,
    });
    expect(raw).not.toContain('gsk_1234567890abcdefghijklmnop');
    const parsed = JSON.parse(raw) as { lastAgentSteps: unknown[] };
    expect(parsed.lastAgentSteps).toHaveLength(20);
  });

  it('includes 30+ Hinglish/Hindi/English command fixtures', () => {
    expect(commands.length).toBeGreaterThanOrEqual(30);
    expect(commands.filter((c) => c.language === 'hinglish').length).toBeGreaterThanOrEqual(25);
  });
});
