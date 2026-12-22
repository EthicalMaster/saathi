import { describe, expect, it, vi } from 'vitest';
import { AnthropicAdapter } from '../../src/main/providers/adapters/anthropic';
import { DeepSeekAdapter } from '../../src/main/providers/adapters/deepseek';
import { CostGuard } from '../../src/main/providers/costGuard';
import { sanitizeSchemaForAnthropic } from '../../src/main/providers/schemaSanitizer';

describe('Phase 4 Stage 1: Anthropic, DeepSeek & Cost Guard', () => {
  it('AnthropicAdapter sends x-api-key, anthropic-version, cache_control, sanitized tool schemas, and paginates /v1/models', async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    const seenBodies: Array<Record<string, unknown>> = [];
    let callIdx = 0;

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      if (url.includes('/v1/models')) {
        callIdx++;
        if (callIdx === 1) {
          return new Response(
            JSON.stringify({
              data: [{ id: 'claude-sonnet-test-1', display_name: 'Claude Sonnet Test 1' }],
              has_more: true,
              last_id: 'claude-sonnet-test-1',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            data: [{ id: 'claude-haiku-test-2', display_name: 'Claude Haiku Test 2' }],
            has_more: false,
            last_id: 'claude-haiku-test-2',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      seenBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          model: 'claude-sonnet-test-1',
          stop_reason: 'tool_use',
          content: [
            { type: 'text', text: 'Opening notepad' },
            { type: 'tool_use', id: 'toolu_1', name: 'open_app', input: { name: 'notepad' } },
          ],
          usage: { input_tokens: 120, output_tokens: 30 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const adapter = new AnthropicAdapter({
      getApiKey: () => 'ant-test-key',
      fetchFn: mockFetch,
    });

    const models = await adapter.listModels();
    expect(models.map((m) => m.id)).toEqual(['claude-sonnet-test-1', 'claude-haiku-test-2']);
    expect(seenHeaders[0]?.['x-api-key']).toBe('ant-test-key');
    expect(seenHeaders[0]?.['anthropic-version']).toBe('2023-06-01');

    const res = await adapter.chat({
      model: 'claude-sonnet-test-1',
      messages: [
        { role: 'system', content: 'Stable Saathi prefix' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Look at this' },
            { type: 'image', mimeType: 'image/png', base64: 'AAA=' },
          ],
        },
      ],
      tools: [
        {
          name: 'open_app',
          description: 'Open desktop app',
          parameters: {
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            type: 'object',
            properties: { name: { type: 'string' } },
          },
        },
      ],
    });

    expect(res.toolCalls[0]?.name).toBe('open_app');
    expect(res.usage?.totalTokens).toBe(150);
    const body = seenBodies[0]!;
    expect(body['system']).toEqual([
      { type: 'text', text: 'Stable Saathi prefix', cache_control: { type: 'ephemeral' } },
    ]);
    const toolSchema = ((body['tools'] as Array<{ input_schema: Record<string, unknown> }>)[0]!)
      .input_schema;
    expect(toolSchema['$schema']).toBeUndefined();
    expect(toolSchema['type']).toBe('object');
  });

  it('AnthropicAdapter handles 529 overloaded with retry-after as retryable rate_limit', async () => {
    const adapter = new AnthropicAdapter({
      getApiKey: () => 'ant-test-key',
      fetchFn: async () =>
        new Response('overloaded', { status: 529, headers: { 'retry-after': '3' } }),
    });
    await expect(
      adapter.chat({ model: 'claude-sonnet-test-1', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toMatchObject({ kind: 'rate_limit', statusCode: 529, retryAfterMs: 3000, retryable: true });
  });

  it('DeepSeekAdapter uses official baseUrl and disables transcription', async () => {
    let seenUrl = '';
    const ds = new DeepSeekAdapter({
      getApiKey: () => 'ds-test-key',
      fetchFn: async (url) => {
        seenUrl = String(url);
        return new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    const models = await ds.listModels();
    expect(seenUrl).toContain('https://api.deepseek.com/models');
    expect(models[0]?.id).toBe('deepseek-chat');
    await expect(
      ds.transcribe({ data: new Uint8Array([1]), mimeType: 'audio/wav' }),
    ).rejects.toThrow(/does not support transcription/i);
  });

  it('sanitizeSchemaForAnthropic strips draft metadata and guarantees object properties', () => {
    const out = sanitizeSchemaForAnthropic({
      $schema: 'http://json-schema.org/draft-07/schema#',
      $defs: { a: { type: 'string' } },
      examples: [{ x: 1 }],
    });
    expect(out).toEqual({ type: 'object', properties: {} });
  });

  it('CostGuard enforces strict daily & monthly spend caps from editable price table', () => {
    const guard = new CostGuard({ now: () => new Date('2026-12-22T12:00:00.000Z') });
    const caps = {
      dailyCapUsd: { anthropic: 0.05 },
      monthlyCapUsd: { anthropic: 0.1 },
      priceTable: {
        'anthropic:claude-test': { inputUsdPer1M: 10, outputUsdPer1M: 50 },
      },
    };
    const spent = guard.recordSpend('anthropic', 'claude-test', 2000, 500, caps.priceTable);
    expect(spent).toBeCloseTo(0.045, 5);
    expect(guard.checkCanSpend('anthropic', 0.004, caps).ok).toBe(true);
    const blocked = guard.checkCanSpend('anthropic', 0.01, caps);
    expect(blocked.ok).toBe(false);
    expect(blocked.error?.message).toMatch(/daily spend cap reached/i);
  });
});
