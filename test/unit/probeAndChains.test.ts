import { describe, expect, it } from 'vitest';
import { getDefaultConfig } from '../../src/main/config/store';
import { ProviderError } from '../../src/main/providers/errors';
import { buildAutoChains, probeProviderCapabilities } from '../../src/main/providers/probe';
import { ModelRegistry } from '../../src/main/providers/registry';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';

describe('Capability probing & auto-configured chains', () => {
  it('stops probing a provider immediately on 429 and obeys global cap of 20 calls', async () => {
    const registry = new ModelRegistry();
    let groqCalls = 0;
    let geminiCalls = 0;

    const groqAdapter: ProviderAdapter = {
      id: 'groq',
      listModels: async () => [],
      chat: async () => {
        groqCalls++;
        throw new ProviderError({
          kind: 'rate_limit',
          providerId: 'groq',
          statusCode: 429,
          message: 'Too many requests',
        });
      },
      transcribe: async () => {
        groqCalls++;
        return { text: '', providerId: 'groq', model: 'w' };
      },
      health: async () => ({ ok: true, providerId: 'groq', checkedAt: new Date().toISOString() }),
    };

    const geminiAdapter: ProviderAdapter = {
      id: 'gemini',
      listModels: async () => [],
      chat: async (req) => {
        geminiCalls++;
        return {
          text: 'ok',
          toolCalls: [{ id: 't1', name: 'ping', args: {} }],
          finishReason: 'tool_calls',
          model: req.model,
          providerId: 'gemini',
        };
      },
      transcribe: async (_a, opts) => {
        geminiCalls++;
        return { text: '', providerId: 'gemini', model: opts?.model ?? 'g' };
      },
      health: async () => ({ ok: true, providerId: 'gemini', checkedAt: new Date().toISOString() }),
    };

    const res = await probeProviderCapabilities({
      adapters: new Map<ProviderId, ProviderAdapter>([
        ['groq', groqAdapter],
        ['gemini', geminiAdapter],
      ]),
      registry,
      hasKey: () => true,
      maxPerProviderPerCap: 3,
      maxTotalCalls: 20,
    });

    expect(groqCalls).toBe(1);
    expect(res.rateLimitedProviders).toContain('groq');
    expect(res.probeCallsUsed).toBeLessThanOrEqual(20);
    expect(geminiCalls).toBeGreaterThan(0);

    const cfg = getDefaultConfig();
    const auto = buildAutoChains(res.results, cfg.chains);
    expect(auto['vision+tools'][0]?.providerId).toBe('gemini');
    expect(auto['vision+tools'].some((e) => e.providerId === 'mock')).toBe(false);
  });

  it('orders working providers Groq -> Gemini -> OpenRouter -> Ollama', () => {
    const cfg = getDefaultConfig();
    const now = new Date().toISOString();
    const auto = buildAutoChains(
      [
        { providerId: 'ollama', modelId: 'qwen2.5vl:7b', capability: 'vision', ok: true, latencyMs: 50, probedAt: now },
        { providerId: 'gemini', modelId: 'gemini-2.5-flash', capability: 'vision', ok: true, latencyMs: 200, probedAt: now },
        { providerId: 'groq', modelId: 'scout', capability: 'vision', ok: true, latencyMs: 120, probedAt: now },
        { providerId: 'groq', modelId: 'scout', capability: 'tools', ok: true, latencyMs: 100, probedAt: now },
        { providerId: 'gemini', modelId: 'gemini-2.5-flash', capability: 'tools', ok: true, latencyMs: 200, probedAt: now },
        { providerId: 'ollama', modelId: 'qwen2.5vl:7b', capability: 'tools', ok: true, latencyMs: 50, probedAt: now },
      ],
      cfg.chains,
    );
    expect(auto['vision+tools'].map((e) => e.providerId)).toEqual(['groq', 'gemini', 'ollama']);
  });
});
