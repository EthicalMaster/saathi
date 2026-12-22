import { describe, expect, it, vi } from 'vitest';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';
import {
  isSikhaoStartPhrase,
  isSikhaoStopPhrase,
  SikhaoRecorder,
} from '../../src/main/services/sikhao';
import { runDictation } from '../../src/main/voice/dictation';

describe('Phase E Sikhao & Hinglish Dictation', () => {
  it('Sikhao records intent/control names, skips passwords, and outputs an A6 plan', () => {
    expect(isSikhaoStartPhrase('Saathi, seekho')).toBe(true);
    expect(isSikhaoStopPhrase('ho gaya')).toBe(true);

    const rec = new SikhaoRecorder();
    rec.start();
    expect(rec.record({ kind: 'open_app', controlName: 'notepad' })).toBe(true);
    expect(rec.record({ kind: 'type', controlName: 'Password', text: 'secret', isPassword: true })).toBe(
      false,
    );
    expect(rec.record({ kind: 'type', controlName: 'Enter OTP', text: '123456' })).toBe(false);
    expect(rec.record({ kind: 'type', controlName: 'Editor', text: 'Namaste' })).toBe(true);

    const plan = rec.stop('Write greeting');
    expect(plan.steps).toHaveLength(2);
    expect(JSON.stringify(plan)).not.toContain('secret');
    expect(JSON.stringify(plan)).not.toContain('123456');
  });

  it('runDictation transcribes, optionally rewrites, and pastes via clipboard callback', async () => {
    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const mock = new MockAdapter({
      transcriptText: 'kal meeting 10 baje rakh dena bhai',
      chatHandler: async (req) => ({
        text: 'Please schedule the meeting for 10:00 AM tomorrow.',
        toolCalls: [],
        finishReason: 'stop',
        model: req.model,
        providerId: 'mock',
      }),
    });
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', mock]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const pasteFn = vi.fn(async () => undefined);

    const res = await runDictation({
      audio: { data: new Uint8Array([1, 2, 3, 4]), mimeType: 'audio/wav' },
      router,
      style: 'professional_english',
      pasteFn,
    });
    expect(res.rawTranscript).toContain('meeting');
    expect(res.finalText).toBe('Please schedule the meeting for 10:00 AM tomorrow.');
    expect(pasteFn).toHaveBeenCalledWith(res.finalText);
  });
});
