import { describe, expect, it } from 'vitest';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ProviderError } from '../../src/main/providers/errors';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';

describe('No silent Mock fallback when real keys exist', () => {
  it('throws the real error instead of falling back to mock when real providers fail', async () => {
    const cfg = getDefaultConfig();
    cfg.allowMockProvider = false;
    cfg.budgets.maxRetriesPerModel = 0;
    cfg.providers.groq!.enabled = true;
    cfg.providers.mock!.enabled = true;
    cfg.chains['vision+tools'] = [
      { providerId: 'groq', modelId: 'broken-real-model' },
      { providerId: 'mock', modelId: 'mock-vision-tools-v1' },
    ];

    let mockCalled = false;
    const groqFail: ProviderAdapter = {
      id: 'groq',
      listModels: async () => [],
      chat: async () => {
        throw new ProviderError({
          kind: 'not_found',
          providerId: 'groq',
          statusCode: 404,
          message: 'Groq model broken-real-model does not exist',
        });
      },
      health: async () => ({ ok: false, providerId: 'groq', checkedAt: new Date().toISOString() }),
    };
    const mockSpy = new MockAdapter({
      chatHandler: async (req) => {
        mockCalled = true;
        return {
          text: 'SHOULD NOT RUN',
          toolCalls: [],
          finishReason: 'stop',
          model: req.model,
          providerId: 'mock',
        };
      },
    });

    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([
        ['groq', groqFail],
        ['mock', mockSpy],
      ]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
    });

    await expect(
      router.chat('vision+tools', { messages: [{ role: 'user', content: 'open notepad' }] }),
    ).rejects.toThrow(/404|deprecated|failed/i);
    expect(mockCalled).toBe(false);
  });

  it('uses mock only when zero real keys exist or allowMockProvider is explicitly true', async () => {
    const cfg = getDefaultConfig();
    cfg.allowMockProvider = false;
    cfg.chains['vision+tools'] = [];

    const routerNoKeys = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', new MockAdapter()]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => false,
    });
    const res1 = await routerNoKeys.chat('vision+tools', {
      messages: [{ role: 'user', content: 'hello' }],
    });
    expect(res1.providerId).toBe('mock');

    cfg.allowMockProvider = true;
    const routerOptIn = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', new MockAdapter()]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
    });
    const res2 = await routerOptIn.chat('vision+tools', {
      messages: [{ role: 'user', content: 'hello' }],
    });
    expect(res2.providerId).toBe('mock');
  });

  it('defaults safety mode to ask-for-risky and maxSteps to 25', () => {
    const cfg = getDefaultConfig();
    expect(cfg.safety.mode).toBe('ask-for-risky');
    expect(cfg.budgets.maxSteps).toBe(25);
    expect(cfg.allowMockProvider).toBe(false);
    expect(cfg.useMockDesktop).toBe(true);
    expect(cfg.realDesktopConfirmed).toBe(false);
  });
});
