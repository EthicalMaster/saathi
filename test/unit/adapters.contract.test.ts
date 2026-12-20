import { describe, expect, it } from 'vitest';
import { GeminiAdapter } from '../../src/main/providers/adapters/gemini';
import { GroqAdapter } from '../../src/main/providers/adapters/groq';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { OllamaAdapter } from '../../src/main/providers/adapters/ollama';
import { OpenAICompatAdapter } from '../../src/main/providers/adapters/openaiCompat';
import { OpenRouterAdapter } from '../../src/main/providers/adapters/openrouter';
import { ProviderError } from '../../src/main/providers/errors';
import type { ProviderAdapter } from '../../src/main/providers/types';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeOpenAIMockFetch(): typeof fetch {
  return async (input) => {
    const parsed = new URL(String(input));
    if (parsed.pathname.endsWith('/models')) {
      return jsonResponse({
        data: [
          { id: 'meta-llama/llama-4-scout-17b-16e-instruct', owned_by: 'meta' },
          { id: 'whisper-large-v3-turbo', owned_by: 'openai' },
        ],
      });
    }
    if (parsed.pathname.endsWith('/audio/transcriptions')) {
      return jsonResponse({ text: 'YouTube kholo', language: 'hi' });
    }
    return jsonResponse({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            content: 'Opening app',
            tool_calls: [
              {
                id: 'tc_1',
                type: 'function',
                function: { name: 'open_app', arguments: '{"name":"notepad"}' },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
  };
}

function makeGeminiMockFetch(): typeof fetch {
  return async (input) => {
    const parsed = new URL(String(input));
    if (parsed.pathname.endsWith('/models') && parsed.searchParams.has('key')) {
      return jsonResponse({
        models: [
          {
            name: 'models/gemini-3.1-flash-lite',
            displayName: 'Gemini 3.1 Flash-Lite',
            supportedGenerationMethods: ['generateContent'],
          },
        ],
      });
    }
    return jsonResponse({
      candidates: [
        {
          content: {
            parts: [
              { text: 'Opening app' },
              { functionCall: { name: 'open_app', args: { name: 'notepad' } } },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6, totalTokenCount: 18 },
    });
  };
}

function makeOllamaMockFetch(): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.endsWith('/api/tags')) {
      return jsonResponse({ models: [{ name: 'qwen2.5vl:7b' }] });
    }
    return makeOpenAIMockFetch()(input);
  };
}

const adapters: Array<{ name: string; create: () => ProviderAdapter; testStt?: boolean }> = [
  { name: 'mock', create: () => new MockAdapter(), testStt: true },
  {
    name: 'openai-compat',
    create: () =>
      new OpenAICompatAdapter({
        baseUrl: 'https://example.test/v1',
        getApiKey: () => 'test-key',
        fetchFn: makeOpenAIMockFetch(),
      }),
    testStt: true,
  },
  {
    name: 'groq',
    create: () =>
      new GroqAdapter({
        getApiKey: () => 'test-key',
        fetchFn: makeOpenAIMockFetch(),
      }),
    testStt: true,
  },
  {
    name: 'gemini',
    create: () =>
      new GeminiAdapter({
        getApiKey: () => 'test-key',
        fetchFn: makeGeminiMockFetch(),
      }),
    testStt: true,
  },
  {
    name: 'openrouter',
    create: () =>
      new OpenRouterAdapter({
        getApiKey: () => 'test-key',
        fetchFn: makeOpenAIMockFetch(),
      }),
  },
  {
    name: 'ollama',
    create: () =>
      new OllamaAdapter({
        baseUrl: 'http://localhost:11434',
        fetchFn: makeOllamaMockFetch(),
      }),
  },
];

describe('Provider Adapter Shared Contract Suite', () => {
  for (const spec of adapters) {
    describe(spec.name, () => {
      it('discovers models via listModels()', async () => {
        const adapter = spec.create();
        const models = await adapter.listModels();
        expect(models.length).toBeGreaterThan(0);
        expect(models[0]?.providerId).toBe(spec.name);
        expect(models[0]?.capabilities.length).toBeGreaterThan(0);
      });

      it('passes health()', async () => {
        const adapter = spec.create();
        const h = await adapter.health();
        expect(h.ok).toBe(true);
        expect(h.providerId).toBe(spec.name);
      });

      it('supports chat() with vision image + tool call', async () => {
        const adapter = spec.create();
        const res = await adapter.chat({
          model: 'test-model',
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Notepad kholo' },
                { type: 'image', mimeType: 'image/png', base64: 'AAAA' },
              ],
            },
          ],
          tools: [{ name: 'open_app', description: 'Open app', parameters: { type: 'object' } }],
        });
        expect(res.providerId).toBe(spec.name);
        expect(res.toolCalls.length).toBeGreaterThan(0);
      });

      if (spec.testStt) {
        it('supports transcribe()', async () => {
          const adapter = spec.create();
          const t = await adapter.transcribe?.(
            { data: new Uint8Array([1, 2, 3, 4]), mimeType: 'audio/wav' },
            { language: 'hinglish' },
          );
          expect(t?.text.length).toBeGreaterThan(0);
        });
      }
    });
  }

  it('Groq handles 429 retry-after explicitly', async () => {
    const adapter = new GroqAdapter({
      getApiKey: () => 'test-key',
      fetchFn: async () => jsonResponse({ error: 'rate limit' }, 429, { 'retry-after': '2' }),
    });
    await expect(
      adapter.chat({ model: 'llama-3.3-70b-versatile', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toMatchObject({
      kind: 'rate_limit',
      statusCode: 429,
      retryAfterMs: 2000,
    });
  });

  it('OpenAI-compat throws malformed_tool_call on broken tool JSON', async () => {
    const adapter = new OpenAICompatAdapter({
      baseUrl: 'https://example.test/v1',
      getApiKey: () => 'test-key',
      fetchFn: async () =>
        jsonResponse({
          choices: [
            {
              message: {
                tool_calls: [{ id: '1', function: { name: 'click', arguments: '{broken' } }],
              },
            },
          ],
        }),
    });
    let caught: unknown;
    try {
      await adapter.chat({ model: 'm', messages: [{ role: 'user', content: 'click' }] });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).kind).toBe('malformed_tool_call');
  });
});
