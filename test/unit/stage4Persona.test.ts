import { describe, expect, it } from 'vitest';
import { SessionContextStore, understandByRules } from '../../src/main/agent/understand';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';
import { getDefaultConfig } from '../../src/main/config/store';
import {
  allowsHumor,
  detectUserMood,
  generateGroundedChatReply,
  loadPersonaPrompt,
  ReplyHistory,
} from '../../src/main/services/assistantReply';

describe('Stage 4: Persona, mood-aware humor, non-repeating replies & 10+ turn context', () => {
  it('loads config/persona.md and blocks jokes during failures, confirmations, and upset/serious moments', () => {
    const persona = loadPersonaPrompt();
    expect(persona.toLowerCase()).toContain('zyp');
    expect(persona.toLowerCase()).toContain('no jokes');

    expect(allowsHumor(detectUserMood('tell me a joke'))).toBe(true);
    expect(allowsHumor(detectUserMood('hey how are you'))).toBe(true);
    expect(allowsHumor(detectUserMood('I am frustrated and tired of this'))).toBe(false);
    expect(allowsHumor(detectUserMood('urgent exam deadline'))).toBe(false);
    expect(allowsHumor(detectUserMood('open notepad', { isFailure: true }))).toBe(false);
    expect(allowsHumor(detectUserMood('send email', { isConfirmation: true }))).toBe(false);
  });

  it('never repeats recent openings or replies in offline fallback or live chat', async () => {
    const history = new ReplyHistory();
    const r1 = await generateGroundedChatReply({ userText: 'hello', language: 'en', history });
    const r2 = await generateGroundedChatReply({ userText: 'hello', language: 'en', history });
    const r3 = await generateGroundedChatReply({ userText: 'hello', language: 'en', history });
    expect(new Set([r1, r2, r3]).size).toBe(3);

    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    let calls = 0;
    const mock = new MockAdapter({
      chatHandler: async (req) => {
        calls += 1;
        return {
          text: calls === 1 ? 'Chai pi lo pehle, phir kaam karte hain!' : 'Batao boss, next step kya hai?',
          toolCalls: [],
          finishReason: 'stop',
          model: req.model,
          providerId: 'mock',
        };
      },
    });
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', mock]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const live1 = await generateGroundedChatReply({ userText: 'hey zyp', language: 'hinglish', router, history });
    const live2 = await generateGroundedChatReply({ userText: 'kya chal raha hai', language: 'hinglish', router, history });
    expect(live1).not.toBe(live2);
  });

  it('resolves context ("isme", "wahi wala", "phir se", corrections) across >= 10 turns', () => {
    const ctx = new SessionContextStore();
    ctx.record({ command: 'open notepad', targetApp: 'notepad', profile: 'operator' });
    for (let i = 0; i < 10; i++) {
      ctx.record({ command: `turn ${i} chat`, profile: 'operator' });
    }
    expect(ctx.getTurns().length).toBeGreaterThanOrEqual(11);

    const ref = ctx.resolveFollowUp('isme mera note likho');
    expect(ref.kind).toBe('reference');
    expect(ref.targetApp).toBe('notepad');

    const spec = understandByRules('wahi wala save kar do', ctx);
    expect(spec.target_app).toBe('notepad');

    ctx.record({ command: 'open calculator', targetApp: 'calculator', profile: 'operator' });
    expect(ctx.resolveFollowUp('phir se').resolved).toBe('open calculator');
    expect(ctx.resolveFollowUp('nahi, maine open chrome kaha tha')).toEqual({
      resolved: 'open chrome',
      kind: 'correction',
      targetApp: 'calculator',
    });
  });
});
