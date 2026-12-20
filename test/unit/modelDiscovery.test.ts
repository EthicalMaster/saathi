import { describe, expect, it } from 'vitest';
import { getDefaultConfig } from '../../src/main/config/store';
import { GeminiAdapter } from '../../src/main/providers/adapters/gemini';
import { GroqAdapter } from '../../src/main/providers/adapters/groq';
import { OllamaAdapter } from '../../src/main/providers/adapters/ollama';
import { OpenAICompatAdapter } from '../../src/main/providers/adapters/openaiCompat';
import { OpenRouterAdapter } from '../../src/main/providers/adapters/openrouter';
import { ModelRegistry } from '../../src/main/providers/registry';
import { refreshProviderModels } from '../../src/main/providers/refresh';
import { ProviderRouter } from '../../src/main/providers/router';
import { inferCapabilitiesFromModelId, type ProviderAdapter, type ProviderId } from '../../src/main/providers/types';

function jsonRes(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('Model discovery pagination & untagged preservation (regression tests)', () => {
  it('Gemini requests pageSize=1000, follows nextPageToken until exhausted, and never drops unknown models', async () => {
    const requestedUrls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requestedUrls.push(url.toString());
      expect(url.searchParams.get('pageSize')).toBe('1000');

      const token = url.searchParams.get('pageToken');
      if (!token) {
        return jsonRes({
          models: [
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/mystery-internal-v1', supportedGenerationMethods: [] },
          ],
          nextPageToken: 'tok_page_2',
        });
      }
      if (token === 'tok_page_2') {
        return jsonRes({
          models: [
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          ],
          nextPageToken: 'tok_page_3',
        });
      }
      return jsonRes({
        models: [
          { name: 'models/gemini-live-exp', supportedGenerationMethods: ['bidiGenerateContent'] },
        ],
      });
    };

    const adapter = new GeminiAdapter({ getApiKey: () => 'test-key', fetchFn });
    const models = await adapter.listModels();

    expect(requestedUrls).toHaveLength(3);
    expect(models.map((m) => m.id)).toEqual([
      'gemini-2.5-flash',
      'mystery-internal-v1',
      'text-embedding-004',
      'gemini-live-exp',
    ]);
    expect(models.find((m) => m.id === 'mystery-internal-v1')?.capabilities).toEqual(['untagged']);
    expect(models.find((m) => m.id === 'text-embedding-004')?.capabilities).toEqual(['embedding']);
    expect(models.find((m) => m.id === 'gemini-live-exp')?.capabilities).toEqual(['realtime']);
  });

  it('Groq follows has_more + last_id cursor pagination until exhausted', async () => {
    const requestedUrls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requestedUrls.push(url.toString());
      if (!url.searchParams.get('after')) {
        return jsonRes({
          data: [{ id: 'llama-3.3-70b-versatile', owned_by: 'meta' }],
          has_more: true,
          last_id: 'llama-3.3-70b-versatile',
        });
      }
      return jsonRes({
        data: [{ id: 'whisper-large-v3-turbo', owned_by: 'openai' }],
        has_more: false,
      });
    };

    const adapter = new GroqAdapter({ getApiKey: () => 'test-key', fetchFn });
    const models = await adapter.listModels();
    expect(requestedUrls).toHaveLength(2);
    expect(new URL(requestedUrls[1]!).searchParams.get('after')).toBe('llama-3.3-70b-versatile');
    expect(models.map((m) => m.id)).toEqual(['llama-3.3-70b-versatile', 'whisper-large-v3-turbo']);
  });

  it('OpenAI-compat follows Link rel="next" header pagination and guards cycles', async () => {
    let calls = 0;
    const fetchFn: typeof fetch = async (input) => {
      calls++;
      const url = String(input);
      if (url.endsWith('/models')) {
        return jsonRes(
          { data: [{ id: 'model-alpha' }] },
          200,
          { Link: '<https://api.example.test/v1/models?page=2>; rel="next"' },
        );
      }
      // Return same link again to ensure cycle guard terminates cleanly
      return jsonRes(
        { data: [{ id: 'model-beta' }] },
        200,
        { Link: '<https://api.example.test/v1/models?page=2>; rel="next"' },
      );
    };

    const adapter = new OpenAICompatAdapter({
      baseUrl: 'https://api.example.test/v1',
      getApiKey: () => 'test-key',
      fetchFn,
    });
    const models = await adapter.listModels();
    expect(calls).toBe(2);
    expect(models.map((m) => m.id)).toEqual(['model-alpha', 'model-beta']);
    expect(models[0]?.capabilities).toEqual(['untagged']);
  });

  it('OpenRouter sends max limit=1000, follows offset pagination, and parses modality metadata', async () => {
    const requestedUrls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requestedUrls.push(url.toString());
      expect(url.searchParams.get('limit')).toBe('1000');
      const offset = Number(url.searchParams.get('offset') ?? '0');
      if (offset === 0) {
        return jsonRes({
          data: [
            {
              id: 'vendor/custom-mm:free',
              architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
              supported_parameters: ['tools', 'structured_outputs'],
            },
          ],
          total: 2,
        });
      }
      return jsonRes({
        data: [{ id: 'vendor/no-metadata-model' }],
        total: 2,
      });
    };

    const adapter = new OpenRouterAdapter({ getApiKey: () => 'test-key', fetchFn });
    const models = await adapter.listModels();
    expect(requestedUrls).toHaveLength(2);
    expect(new URL(requestedUrls[1]!).searchParams.get('offset')).toBe('1');
    expect(models[0]?.capabilities).toEqual(expect.arrayContaining(['text', 'vision', 'tools', 'json']));
    expect(models[1]?.capabilities).toEqual(['untagged']);
  });

  it('Ollama follows cursor pagination if returned and marks unknown models as untagged', async () => {
    const requestedUrls: string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requestedUrls.push(url.toString());
      if (!url.searchParams.get('cursor')) {
        return jsonRes({
          models: [{ name: 'qwen2.5vl:7b' }],
          next_cursor: 'page2',
        });
      }
      return jsonRes({
        models: [{ name: 'my-finetune:latest' }],
      });
    };

    const adapter = new OllamaAdapter({ baseUrl: 'http://localhost:11434', fetchFn });
    const models = await adapter.listModels();
    expect(requestedUrls).toHaveLength(2);
    expect(models.map((m) => m.id)).toEqual(['qwen2.5vl:7b', 'my-finetune:latest']);
    expect(models[1]?.capabilities).toEqual(['untagged']);
  });

  it('inferCapabilitiesFromModelId returns untagged for unknown model IDs', () => {
    expect(inferCapabilitiesFromModelId('proprietary-xyz-2026')).toEqual(['untagged']);
    expect(inferCapabilitiesFromModelId('whisper-large-v3-turbo')).toEqual(['stt']);
  });

  it('refreshProviderModels bypasses cache TTL, logs list_models attempts, reports exact errors, and keeps custom models', async () => {
    let now = 1000;
    const registry = new ModelRegistry({ ttlMs: 60000, now: () => now });
    registry.addUserModel({
      id: 'shared-custom-id',
      providerId: 'groq',
      name: 'Groq Custom',
      capabilities: ['text'],
      source: 'user',
    });
    registry.addUserModel({
      id: 'shared-custom-id',
      providerId: 'gemini',
      name: 'Gemini Custom',
      capabilities: ['untagged'],
      source: 'user',
    });

    let groqCalls = 0;
    const groqAdapter: ProviderAdapter = {
      id: 'groq',
      listModels: async (_sig, opts) => {
        groqCalls++;
        opts?.onPage?.(1, 1);
        opts?.onPage?.(2, 2);
        return [
          {
            id: `groq-m-${groqCalls}`,
            providerId: 'groq',
            name: `groq-m-${groqCalls}`,
            capabilities: ['text'],
            source: 'discovered',
          },
        ];
      },
      chat: async () => {
        throw new Error('not used');
      },
      health: async () => ({ ok: true, providerId: 'groq', checkedAt: new Date().toISOString() }),
    };

    const geminiAdapter: ProviderAdapter = {
      id: 'gemini',
      listModels: async () => {
        throw new Error('Gemini API returned HTTP 403: API key invalid');
      },
      chat: async () => {
        throw new Error('not used');
      },
      health: async () => ({ ok: false, providerId: 'gemini', checkedAt: new Date().toISOString() }),
    };

    const cfg = getDefaultConfig();
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([
        ['groq', groqAdapter],
        ['gemini', geminiAdapter],
      ]),
      registry,
      getConfig: () => cfg,
    });

    // Populate cache first
    await registry.discoverForAdapter(groqAdapter);
    expect(groqCalls).toBe(1);

    // Immediately refresh (still inside TTL) — MUST bypass cache!
    now += 100;
    const progressEvents: string[] = [];
    const response = await refreshProviderModels({
      adapters: [groqAdapter, geminiAdapter],
      registry,
      router,
      onProgress: (e) => progressEvents.push(`${e.providerId}:${e.status}`),
    });

    expect(groqCalls).toBe(2);
    const groqRes = response.results.find((r) => r.providerId === 'groq');
    const geminiRes = response.results.find((r) => r.providerId === 'gemini');
    expect(groqRes).toMatchObject({
      ok: true,
      foundCount: 1,
      pagesFetched: 2,
      cacheBypassed: true,
    });
    expect(geminiRes).toMatchObject({
      ok: false,
      foundCount: 0,
      cacheBypassed: true,
      error: 'Gemini API returned HTTP 403: API key invalid',
    });

    // Progress emitted for every provider
    expect(progressEvents).toContain('groq:loading');
    expect(progressEvents).toContain('groq:done');
    expect(progressEvents).toContain('gemini:loading');
    expect(progressEvents).toContain('gemini:error');

    // Attempt log contains both list_models attempts
    const listLogs = router.attemptLog.list().filter((l) => l.capability === 'list_models');
    expect(listLogs).toHaveLength(2);
    expect(listLogs[0]).toMatchObject({ providerId: 'groq', outcome: 'success' });
    expect(listLogs[1]).toMatchObject({
      providerId: 'gemini',
      outcome: 'error',
      errorMessage: 'Gemini API returned HTTP 403: API key invalid',
    });

    // Custom models on BOTH providers remain intact
    expect(
      response.models.some((m) => m.providerId === 'groq' && m.id === 'shared-custom-id' && m.source === 'user'),
    ).toBe(true);
    expect(
      response.models.some((m) => m.providerId === 'gemini' && m.id === 'shared-custom-id' && m.source === 'user'),
    ).toBe(true);
  });
});
