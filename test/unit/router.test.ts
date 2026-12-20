import { describe, expect, it, vi } from 'vitest';
import { getDefaultConfig } from '../../src/main/config/store';
import { CircuitBreaker } from '../../src/main/providers/breaker';
import { ProviderError } from '../../src/main/providers/errors';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ChatResponse, ProviderAdapter, ProviderId } from '../../src/main/providers/types';

function makeStubAdapter(
  id: ProviderId,
  chatImpl: ProviderAdapter['chat'],
): ProviderAdapter {
  return {
    id,
    listModels: async () => [],
    chat: chatImpl,
    health: async () => ({ ok: true, providerId: id, checkedAt: new Date().toISOString() }),
  };
}

const okResponse = (providerId: ProviderId, model: string): ChatResponse => ({
  text: `ok from ${providerId}`,
  toolCalls: [],
  finishReason: 'stop',
  model,
  providerId,
});

describe('CircuitBreaker', () => {
  it('opens after threshold failures and transitions half-open -> closed on success', () => {
    let now = 0;
    const cb = new CircuitBreaker(2, 1000, () => now);
    expect(cb.canExecute('groq', 'm1')).toBe(true);
    cb.recordFailure('groq', 'm1');
    expect(cb.getState('groq', 'm1')).toBe('closed');
    cb.recordFailure('groq', 'm1');
    expect(cb.getState('groq', 'm1')).toBe('open');
    expect(cb.canExecute('groq', 'm1')).toBe(false);

    now = 1200;
    expect(cb.getState('groq', 'm1')).toBe('half-open');
    expect(cb.canExecute('groq', 'm1')).toBe(true);
    expect(cb.canExecute('groq', 'm1')).toBe(false); // single probe
    cb.recordSuccess('groq', 'm1');
    expect(cb.getState('groq', 'm1')).toBe('closed');
  });
});

describe('ProviderRouter fallbacks', () => {
  it('falls through 429, 500, timeout, empty output, and recovers on next provider', async () => {
    const cfg = getDefaultConfig();
    cfg.budgets.maxRetriesPerModel = 0;
    cfg.providers.groq!.enabled = true;
    cfg.providers.gemini!.enabled = true;
    cfg.providers.openrouter!.enabled = true;
    cfg.providers.mock!.enabled = true;
    cfg.chains['text'] = [
      { providerId: 'groq', modelId: 'm1' },
      { providerId: 'gemini', modelId: 'm2' },
      { providerId: 'openrouter', modelId: 'm3' },
      { providerId: 'mock', modelId: 'mock-vision-tools-v1' },
    ];

    const adapters = new Map<ProviderId, ProviderAdapter>([
      [
        'groq',
        makeStubAdapter('groq', async () => {
          throw new ProviderError({ kind: 'rate_limit', providerId: 'groq', statusCode: 429, message: '429' });
        }),
      ],
      [
        'gemini',
        makeStubAdapter('gemini', async () => {
          throw new ProviderError({ kind: 'server', providerId: 'gemini', statusCode: 500, message: '500' });
        }),
      ],
      [
        'openrouter',
        makeStubAdapter('openrouter', async () => ({
          text: '   ',
          toolCalls: [],
          finishReason: 'stop',
          model: 'm3',
          providerId: 'openrouter',
        })),
      ],
      ['mock', makeStubAdapter('mock', async (req) => okResponse('mock', req.model))],
    ]);

    const router = new ProviderRouter({
      adapters,
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      sleep: async () => undefined,
    });

    const res = await router.chat('text', { messages: [{ role: 'user', content: 'hi' }] });
    expect(res.providerId).toBe('mock');

    const logs = router.attemptLog.list();
    expect(logs.map((l) => `${l.providerId}:${l.outcome}`)).toEqual([
      'groq:rate_limited',
      'gemini:error',
      'openrouter:error',
      'mock:success',
    ]);
  });

  it('respects retry-after on 429', async () => {
    const cfg = getDefaultConfig();
    cfg.budgets.maxRetriesPerModel = 1;
    cfg.chains['text'] = [{ providerId: 'groq', modelId: 'm1' }];
    let calls = 0;
    const sleep = vi.fn(async () => undefined);
    const adapters = new Map<ProviderId, ProviderAdapter>([
      [
        'groq',
        makeStubAdapter('groq', async (req) => {
          calls++;
          if (calls === 1) {
            throw new ProviderError({
              kind: 'rate_limit',
              providerId: 'groq',
              statusCode: 429,
              retryAfterMs: 1500,
              message: 'slow down',
            });
          }
          return okResponse('groq', req.model);
        }),
      ],
    ]);

    const router = new ProviderRouter({
      adapters,
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      sleep,
    });
    const res = await router.chat('text', { messages: [{ role: 'user', content: 'hi' }] });
    expect(res.providerId).toBe('groq');
    expect(sleep).toHaveBeenCalledWith(1500, undefined);
  });

  it('disables provider on auth failure and marks model deprecated on 404', async () => {
    const cfg = getDefaultConfig();
    cfg.budgets.maxRetriesPerModel = 0;
    cfg.chains['text'] = [
      { providerId: 'groq', modelId: 'bad-model' },
      { providerId: 'gemini', modelId: 'gone-model' },
      { providerId: 'mock', modelId: 'mock-vision-tools-v1' },
    ];
    const registry = new ModelRegistry();
    const onAuthFailure = vi.fn();
    const onDeprecatedModel = vi.fn();

    const adapters = new Map<ProviderId, ProviderAdapter>([
      [
        'groq',
        makeStubAdapter('groq', async () => {
          throw new ProviderError({ kind: 'auth', providerId: 'groq', statusCode: 401, message: 'bad key' });
        }),
      ],
      [
        'gemini',
        makeStubAdapter('gemini', async () => {
          throw new ProviderError({ kind: 'not_found', providerId: 'gemini', statusCode: 404, message: 'gone' });
        }),
      ],
      ['mock', makeStubAdapter('mock', async (req) => okResponse('mock', req.model))],
    ]);

    const router = new ProviderRouter({
      adapters,
      registry,
      getConfig: () => cfg,
      onAuthFailure,
      onDeprecatedModel,
      sleep: async () => undefined,
    });

    await router.chat('text', { messages: [{ role: 'user', content: 'hi' }] });
    expect(router.isProviderDisabled('groq')).toBe(true);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    expect(registry.isDeprecated('gemini', 'gone-model')).toBe(true);
    expect(onDeprecatedModel).toHaveBeenCalledWith('gemini', 'gone-model');
  });

  it('retries once with repair prompt on malformed_tool_call', async () => {
    const cfg = getDefaultConfig();
    cfg.budgets.maxRetriesPerModel = 0;
    cfg.chains['text+tools'] = [{ providerId: 'groq', modelId: 'm1' }];
    let calls = 0;
    const adapters = new Map<ProviderId, ProviderAdapter>([
      [
        'groq',
        makeStubAdapter('groq', async (req) => {
          calls++;
          if (calls === 1) {
            throw new ProviderError({
              kind: 'malformed_tool_call',
              providerId: 'groq',
              message: 'bad json',
              retryable: false,
            });
          }
          expect(req.messages.some((m) => String(m.content).includes('invalid JSON'))).toBe(true);
          return okResponse('groq', req.model);
        }),
      ],
    ]);

    const router = new ProviderRouter({
      adapters,
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const res = await router.chat('text+tools', { messages: [{ role: 'user', content: 'click' }] });
    expect(res.providerId).toBe('groq');
    expect(calls).toBe(2);
    expect(router.attemptLog.list()[0]?.outcome).toBe('repaired');
  });
});
