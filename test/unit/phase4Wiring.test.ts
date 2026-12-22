import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import defaultConfig from '../../config/providers.default.json';
import type { AppConfig } from '../../src/shared/schemas';
import { buildWriterDraft, createXlsxWorkbook, readBackXlsx } from '../../src/main/office/tableBuilder';
import { GeminiAdapter } from '../../src/main/providers/adapters/gemini';
import { CostGuard } from '../../src/main/providers/costGuard';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter } from '../../src/main/providers/types';

const tmpDirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-p4w-'));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('Phase 4 Wiring: CostGuard in Router, Gemini TTS, Office XLSX & Writer Draft', () => {
  it('blocks a paid provider when daily spend cap is reached and falls through cleanly', async () => {
    const dir = makeTmp();
    const costGuard = new CostGuard({ dataDir: dir });
    const cfg = structuredClone(defaultConfig) as unknown as AppConfig;
    cfg.allowMockProvider = false;
    cfg.providers.anthropic = { ...cfg.providers.anthropic!, enabled: true, paid: true };
    cfg.providers.groq = { ...cfg.providers.groq!, enabled: true, paid: false };
    cfg.chains['text'] = [
      { providerId: 'anthropic', modelId: 'claude-test' },
      { providerId: 'groq', modelId: 'llama-free' },
    ];
    cfg.spendCaps.dailyCapUsd['anthropic'] = 0.01;
    cfg.spendCaps.priceTable['anthropic:claude-test'] = { inputUsdPer1M: 100, outputUsdPer1M: 100 };

    // Exhaust cap via prior spend
    costGuard.recordSpend('anthropic', 'claude-test', 1000, 1000, cfg.spendCaps.priceTable);

    let anthropicCalls = 0;
    const fakeAnthropic: ProviderAdapter = {
      id: 'anthropic',
      async listModels() { return []; },
      async health() { return { ok: true, providerId: 'anthropic', checkedAt: '' }; },
      async chat() {
        anthropicCalls++;
        return { text: 'paid', toolCalls: [], finishReason: 'stop', model: 'claude-test', providerId: 'anthropic' };
      },
    };
    const fakeGroq: ProviderAdapter = {
      id: 'groq',
      async listModels() { return []; },
      async health() { return { ok: true, providerId: 'groq', checkedAt: '' }; },
      async chat() {
        return { text: 'free fallback ok', toolCalls: [], finishReason: 'stop', model: 'llama-free', providerId: 'groq' };
      },
    };

    const router = new ProviderRouter({
      adapters: new Map([['anthropic', fakeAnthropic], ['groq', fakeGroq]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
      costGuard,
    });

    const res = await router.chat('text', { messages: [{ role: 'user', content: 'hi' }] });
    expect(res.text).toBe('free fallback ok');
    expect(anthropicCalls).toBe(0);
  });

  it('converts Gemini TTS PCM output into valid RIFF WAV audio', async () => {
    const pcm = Buffer.alloc(64, 1);
    const adapter = new GeminiAdapter({
      getApiKey: () => 'fake-key',
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/L16;rate=24000',
                        data: pcm.toString('base64'),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    const out = await adapter.speak('Theek hai');
    expect(out.mimeType).toBe('audio/wav');
    expect(Buffer.from(out.data).subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(Buffer.from(out.data).length).toBe(44 + 64);
  });

  it('creates real .xlsx workbooks with formulas, verifies read-back, and enforces draft-only writer', () => {
    const outPath = path.join(makeTmp(), 'budget.xlsx');
    const created = createXlsxWorkbook({
      outputPath: outPath,
      sheetName: 'Budget',
      headers: ['Item', 'Cost'],
      rows: [
        ['Panel', 15000],
        ['Battery', 12000],
        ['Total', { value: 27000, formula: '=SUM(B2:B3)' }],
      ],
    });
    expect(created.sizeBytes).toBeGreaterThan(200);
    const rb = readBackXlsx(outPath);
    expect(rb.headers).toEqual(['Item', 'Cost']);
    expect(rb.formulas).toEqual(['=SUM(B2:B3)']);
    expect(rb.rows).toHaveLength(3);

    const draft = buildWriterDraft({ purpose: 'meeting shift', recipient: 'Aarav', language: 'hinglish' });
    expect(draft.sendBlocked).toBe(true);
    expect(draft.body).toContain('Namaste Aarav');
  });
});
