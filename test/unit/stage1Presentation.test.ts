import { describe, expect, it, vi } from 'vitest';
import { AgentLoop } from '../../src/main/agent/loop';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ProviderError } from '../../src/main/providers/errors';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';
import {
  getSlowWaitLine,
  InternalCancelError,
  isInternalCancel,
  looksTechnical,
  presentFailure,
  presentUserMessage,
} from '../../src/main/services/presentation';
import type { AgentStatusEvent } from '../../src/shared/types';

describe('Stage 1: Human-only errors, internal cancels, failover & checkpoint continuation', () => {
  it('never leaks technical strings from any error type into UI or TTS messages', () => {
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';

    const samples: unknown[] = [
      abortErr,
      new ProviderError({ kind: 'aborted', providerId: 'gemini', message: 'gemini request aborted' }),
      'gemini request aborted',
      'groq request timed out after 30000ms',
      'All providers in chain "vision+tools" failed: gemini:gemini-3.1-flash-lite (bad_request: HTTP 400 {"error":{"status":"INVALID_ARGUMENT"}})',
      'HTTP 429 rate limit exceeded',
      'HTTP 401 authentication failed: invalid api key',
      'HTTP 500 internal server error',
      new TypeError("Cannot read properties of undefined (reading 'foo')"),
      'connect ECONNREFUSED 127.0.0.1:11434',
      'wall-time budget exceeded (120000ms)',
      'token budget exceeded (100000/100000)',
      'Circuit breaker open',
      undefined,
      '[object Object]',
      'Error: boom\n    at foo (C:\\app\\index.ts:12:3)',
    ];

    for (const lang of ['en', 'hi', 'hinglish'] as const) {
      for (const sample of samples) {
        const shown = presentFailure(sample, { language: lang, goal: 'open notepad' });
        expect(shown.message.trim().length).toBeGreaterThan(5);
        expect(looksTechnical(shown.message)).toBe(false);
        expect(shown.message.toLowerCase()).not.toContain('gemini');
        expect(shown.message.toLowerCase()).not.toContain('aborted');
        expect(shown.message.toLowerCase()).not.toContain('http ');
        expect(shown.message.toLowerCase()).not.toContain('error:');
        expect(shown.message.toLowerCase()).not.toContain('undefined');
        expect(shown.message.toLowerCase()).not.toContain('invalid_argument');

        if (typeof sample === 'string') {
          const guarded = presentUserMessage(sample, { language: lang, phase: 'error' });
          expect(looksTechnical(guarded)).toBe(false);
        }
      }
    }
  });

  it('recognizes internal cancels (preview/race/superseded) silently', () => {
    for (const reason of ['preview', 'race', 'superseded'] as const) {
      const err = new InternalCancelError(reason);
      expect(isInternalCancel(err)).toBe(true);
    }
    expect(isInternalCancel(new Error('real failure'))).toBe(false);
  });

  it('reproduces journal item 1 ("gemini request aborted") and fails over to next provider while preserving completed checkpoint', async () => {
    const driver = new MockDesktopDriver();
    const openSpy = vi.spyOn(driver, 'openApp');

    let geminiCalls = 0;
    const gemini = new MockAdapter({
      chatHandler: async () => {
        geminiCalls += 1;
        // Simulate internal adapter timeout abort (caller signal is NOT aborted!)
        throw new ProviderError({
          kind: 'aborted',
          providerId: 'gemini',
          message: 'gemini request aborted',
          retryable: false,
        });
      },
    });

    let groqCalls = 0;
    const groq = new MockAdapter({
      chatHandler: async (req) => {
        groqCalls += 1;
        if (groqCalls === 1) {
          return {
            text: '',
            toolCalls: [{ id: 'tc1', name: 'open_app', args: { name: 'notepad' } }],
            finishReason: 'tool_calls',
            model: req.model,
            providerId: 'groq',
          };
        }
        return {
          text: '',
          toolCalls: [{ id: 'tc2', name: 'finish', args: { summary: 'Notepad khol diya.', success: true } }],
          finishReason: 'tool_calls',
          model: req.model,
          providerId: 'groq',
        };
      },
    });

    const cfg = getDefaultConfig();
    cfg.budgets.maxRetriesPerModel = 0;
    cfg.budgets.twoStageVisionPlanning = false;
    cfg.providers.gemini!.enabled = true;
    cfg.providers.groq!.enabled = true;
    cfg.chains['vision+tools'] = [
      { providerId: 'gemini', modelId: 'gemini-2.5-flash' },
      { providerId: 'groq', modelId: 'meta-llama/llama-4-scout-17b-16e-instruct' },
    ];

    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([
        ['gemini', gemini],
        ['groq', groq],
      ]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
    });

    const events: AgentStatusEvent[] = [];
    const loop = new AgentLoop({
      router,
      driver,
      getConfig: () => cfg,
      disableFastPath: true,
      onStatus: (evt) => events.push(evt),
    });

    const res = await loop.run('open notepad');
    expect(res.status).toBe('completed');
    expect(geminiCalls).toBe(2); // Tried on step 1 & step 2, failed over seamlessly both times
    expect(groqCalls).toBe(2);
    expect(openSpy).toHaveBeenCalledTimes(1); // Did not repeat completed action!
    for (const ev of events) {
      expect(ev.message.toLowerCase()).not.toContain('gemini request aborted');
      expect(looksTechnical(ev.message)).toBe(false);
    }
  });

  it('reports honest completed vs incomplete steps when every provider fails', async () => {
    const driver = new MockDesktopDriver();
    let callCount = 0;
    const flaky = new MockAdapter({
      chatHandler: async (req) => {
        callCount += 1;
        if (callCount === 1) {
          return {
            text: '',
            toolCalls: [{ id: 't1', name: 'open_app', args: { name: 'notepad' } }],
            finishReason: 'tool_calls',
            model: req.model,
            providerId: 'groq',
          };
        }
        throw new ProviderError({
          kind: 'aborted',
          providerId: 'groq',
          message: 'groq request aborted',
        });
      },
    });

    const cfg = getDefaultConfig();
    cfg.budgets.maxRetriesPerModel = 0;
    cfg.budgets.twoStageVisionPlanning = false;
    cfg.chains['vision+tools'] = [{ providerId: 'groq', modelId: 'llama-4-scout' }];
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['groq', flaky]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
    });

    const events: AgentStatusEvent[] = [];
    const loop = new AgentLoop({
      router,
      driver,
      getConfig: () => cfg,
      disableFastPath: true,
      onStatus: (evt) => events.push(evt),
    });

    const res = await loop.run('open notepad and write note');
    expect(res.status).toBe('failed');
    expect(res.summary.toLowerCase()).toContain('open app');
    expect(looksTechnical(res.summary)).toBe(false);
  });

  it('emits one natural slow-waiting line after ~4s without nagging', async () => {
    vi.useFakeTimers();
    try {
      const driver = new MockDesktopDriver();
      const slow = new MockAdapter({
        chatHandler: async (req) => {
          await new Promise((r) => setTimeout(r, 4500));
          return {
            text: '',
            toolCalls: [{ id: 'f1', name: 'finish', args: { summary: 'Done.', success: true } }],
            finishReason: 'tool_calls',
            model: req.model,
            providerId: 'groq',
          };
        },
      });
      const cfg = getDefaultConfig();
      cfg.budgets.maxRetriesPerModel = 0;
      cfg.budgets.twoStageVisionPlanning = false;
      cfg.chains['vision+tools'] = [{ providerId: 'groq', modelId: 'llama-4-scout' }];
      const router = new ProviderRouter({
        adapters: new Map<ProviderId, ProviderAdapter>([['groq', slow]]),
        registry: new ModelRegistry(),
        getConfig: () => cfg,
        hasRealProviderKey: () => true,
      });
      const spoken: AgentStatusEvent[] = [];
      const loop = new AgentLoop({
        router,
        driver,
        getConfig: () => cfg,
        disableFastPath: true,
        onStatus: (evt) => {
          if (evt.speakOnce) spoken.push(evt);
        },
      });
      const runPromise = loop.run('check screen');
      await vi.advanceTimersByTimeAsync(4100);
      expect(spoken).toHaveLength(1);
      expect(looksTechnical(spoken[0]!.message)).toBe(false);
      await vi.advanceTimersByTimeAsync(5000);
      await runPromise;
      expect(getSlowWaitLine('hinglish').length).toBeGreaterThan(5);
    } finally {
      vi.useRealTimers();
    }
  });
});
