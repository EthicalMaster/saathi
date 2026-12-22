import { describe, expect, it } from 'vitest';
import { matchRuleIntent } from '../../src/main/agent/intentRouter';
import { evaluateCheckpoint, shouldEscalateConfidence } from '../../src/main/services/critic';
import { LatencyTracker, pickInstantAck, raceHedged } from '../../src/main/services/latency';
import {
  buildFriendlyReply,
  classifyRawError,
  hasRawErrorLeak,
  type FailureClass,
} from '../../src/main/services/replyEngine';
import { loadAgentProfiles } from '../../src/main/tools/registry';
import {
  CannedSpeechCache,
  hinglishToDevanagariSpeech,
  normalizeTextForSpeech,
  selectNaturalIndianVoice,
} from '../../src/main/voice/indianVoice';

describe('Phase 4 Stages 3–6: Speed, Critic, Writer/Office, Chaos Replies, Indian Voice', () => {
  it('Stage 3: tracks p50/p95 latencies, instant acks, hedged race, and fast intents skip models', async () => {
    const tracker = new LatencyTracker();
    [10, 20, 30, 40, 100].forEach((n) => tracker.record('tool', n));
    expect(tracker.stats('tool').p50).toBe(30);
    expect(tracker.stats('tool').p95).toBe(100);
    expect(pickInstantAck('hinglish')).toBeTruthy();

    const raced = await raceHedged(
      () => new Promise<string>((r) => setTimeout(() => r('slow'), 40)),
      async () => 'fast',
      true,
    );
    expect(raced).toBe('fast');
    expect(matchRuleIntent('volume badhao')?.source).toBe('rules');
  });

  it('Stage 4: Critic validates evidence, escalates low confidence, and loads 6 config profiles incl. writer & office', () => {
    const ok = evaluateCheckpoint({
      definitionOfDone: ['File exists', 'Read-back matches'],
      readBackMatched: true,
      fileExists: true,
      commandExitOk: true,
    });
    expect(ok.pass).toBe(true);
    expect(shouldEscalateConfidence(ok.confidence)).toBe(false);

    const fail = evaluateCheckpoint({
      definitionOfDone: ['Code compiles'],
      readBackMatched: false,
      commandExitOk: false,
      errorOutput: 'SyntaxError',
    });
    expect(fail.pass).toBe(false);
    expect(shouldEscalateConfidence(fail.confidence)).toBe(true);

    const profiles = loadAgentProfiles();
    expect(profiles.size).toBe(6);
    expect(profiles.get('writer')?.riskOverrides['send_message']).toBe('blocked');
    expect(profiles.get('office')?.allowedTools).toContain('file_write');
  });

  it('Stage 5 Chaos: every injected raw failure produces a calm, leak-free reply in EN, HI & Hinglish', () => {
    const injectedErrors = [
      'fetch failed ENOTFOUND api.groq.com',
      'HTTP 401 unauthorized api key',
      'HTTP 403 forbidden',
      'HTTP 404 model not found',
      'HTTP 429 rate limit exceeded',
      'HTTP 500 internal server error',
      'HTTP 529 overloaded',
      'SyntaxError: Unexpected token { in JSON at position 0',
      'TypeError: Cannot read properties of undefined',
      'Request timed out after 30000ms',
      'Permission denied EACCES',
      'Unsaved changes dialog open',
      'Password field blocked by risk gate',
      'Playwright Target closed browser crash',
      'Error: {"error":{"code":500}} at foo (bar.ts:12:4)',
    ];

    for (const raw of injectedErrors) {
      const cls: FailureClass = classifyRawError(raw);
      for (const lang of ['en', 'hi', 'hinglish'] as const) {
        const { message, recovery } = buildFriendlyReply(cls, lang, 120);
        expect(message.length).toBeGreaterThan(8);
        expect(hasRawErrorLeak(message), `Leak in "${message}" for raw="${raw}"`).toBe(false);
        expect(recovery.steps.length).toBeGreaterThan(0);
      }
    }

    // Confirm >=6 varied phrasings rotate cleanly
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      seen.add(buildFriendlyReply('unknown', 'hinglish').message);
    }
    expect(seen.size).toBe(6);
  });

  it('Stage 6: prefers Indian voices over British, normalizes rupees/URLs/emojis & Hinglish Devanagari, caches canned audio', () => {
    const voices = [
      { name: 'Microsoft Hazel Desktop', lang: 'en-GB' },
      { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
      { name: 'Microsoft Swara Online (Natural)', lang: 'hi-IN', isNeural: true },
    ];

    const hi = selectNaturalIndianVoice('hi', voices);
    expect(hi.chosen?.lang).toBe('hi-IN');
    expect(hi.usedIndianVoice).toBe(true);

    const en = selectNaturalIndianVoice('en', voices);
    expect(en.chosen?.lang).toBe('en-IN');

    const britishOnly = selectNaturalIndianVoice('hinglish', [
      { name: 'Microsoft George', lang: 'en-GB' },
    ]);
    expect(britishOnly.usedIndianVoice).toBe(false);
    expect(britishOnly.hint).toMatch(/Windows Settings/i);

    expect(normalizeTextForSpeech('Total ₹2,350 at https://example.com 🔥 in 5 mins')).toBe(
      'Total 2350 rupees at link in 5 minutes',
    );
    expect(hinglishToDevanagariSpeech('Theek hai, notepad kholo')).toContain('ठीक है');

    const cache = new CannedSpeechCache();
    cache.set('Theek hai', new Uint8Array([1, 2, 3]));
    expect(cache.get('theek hai')).toEqual(new Uint8Array([1, 2, 3]));
  });
});
