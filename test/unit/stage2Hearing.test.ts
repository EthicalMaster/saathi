import { describe, expect, it } from 'vitest';
import {
  assessTranscriptConfidence,
  buildClarifyQuestion,
  buildSttVocabularyPrompt,
  damerauLevenshtein,
  isAffirmativeReply,
  isImpactfulActionText,
  repairTranscriptWithContext,
} from '../../src/main/voice/contextCorrect';
import { computeZeroCrossingRate, EnergyVad, isSpeechLikeFrame } from '../../src/main/voice/vad';
import { VOICE_TEST_COMMANDS } from '../../src/shared/voiceTestSet';

describe('Stage 2: VAD transient rejection, context-aware STT correction, clarification & 30-cmd set', () => {
  it('rejects sharp high-ZCR keyboard clicks and short spikes in VAD, accepts sustained speech', () => {
    const vad = new EnergyVad({ threshold: 0.015, silenceMs: 400, minSpeechMs: 250, minAttackMs: 120 });

    // Alternating +0.2 / -0.2 simulates broadband high-frequency click/clack (ZCR = 1.0)
    const click = new Float32Array(256);
    for (let i = 0; i < click.length; i++) click[i] = i % 2 === 0 ? 0.2 : -0.2;
    expect(computeZeroCrossingRate(click)).toBeGreaterThan(0.9);
    expect(isSpeechLikeFrame(0.2, computeZeroCrossingRate(click), 0.015)).toBe(false);
    expect(vad.processFrame(click, 40).type).toBe('silence');
    expect(vad.processFrame(click, 40).type).toBe('silence');
    expect(vad.processFrame(click, 40).type).toBe('silence');

    // Voiced sine wave (~250 Hz at 16 kHz -> ZCR ~0.03)
    const voiced = new Float32Array(256);
    for (let i = 0; i < voiced.length; i++) voiced[i] = 0.08 * Math.sin((2 * Math.PI * 250 * i) / 16000);
    expect(vad.processFrame(voiced, 40).type).toBe('silence'); // 40ms < 120ms attack
    expect(vad.processFrame(voiced, 40).type).toBe('silence'); // 80ms < 120ms attack
    expect(vad.processFrame(voiced, 40).type).toBe('speech_start'); // 120ms sustained speech!
  });

  it('builds compact STT vocabulary prompt and repairs near-miss words generally', () => {
    const prompt = buildSttVocabularyPrompt({
      brandName: 'Zyp',
      openWindows: ['Report - Notepad', 'Inbox - Gmail'],
      installedApps: ['Calculator', 'Chrome'],
      siteNames: ['YouTube', 'GitHub'],
      recentCommands: ['open youtube please'],
    });
    expect(prompt.length).toBeGreaterThan(10);
    expect(prompt.length).toBeLessThanOrEqual(215);
    expect(prompt).toContain('Zyp');

    expect(damerauLevenshtein('youtueb', 'youtube')).toBe(1);
    const r1 = repairTranscriptWithContext('open youtueb', { brandName: 'Zyp' });
    expect(r1.text).toBe('open youtube');
    expect(r1.changed).toBe(true);

    const r2 = repairTranscriptWithContext('close notpad', { brandName: 'Zyp' });
    expect(r2.text).toBe('close notepad');

    const r3 = repairTranscriptWithContext('hey zip', { brandName: 'Zyp' });
    expect(r3.text).toBe('hey Zyp');

    // Never mutates normal Hinglish/English words
    expect(repairTranscriptWithContext('open chrome and close tab').changed).toBe(false);
    expect(repairTranscriptWithContext('mera kaam batao').changed).toBe(false);
  });

  it('asks "Matlab X?" when confidence is low on impactful actions', () => {
    expect(assessTranscriptConfidence({ avgLogProb: -0.8 })).toBe('low');
    expect(assessTranscriptConfidence({ noSpeechProb: 0.45 })).toBe('low');
    expect(assessTranscriptConfidence({ avgLogProb: -0.1, noSpeechProb: 0.05 })).toBe('high');
    expect(isImpactfulActionText('close youtube')).toBe(true);
    expect(isImpactfulActionText('scroll down')).toBe(false);
    expect(buildClarifyQuestion('close youtube', 'hinglish')).toBe('Matlab "close youtube"?');
    expect(isAffirmativeReply('haan')).toBe(true);
    expect(isAffirmativeReply('yes')).toBe(true);
  });

  it('includes exactly 30 balanced EN/HI/Hinglish voice test-set commands', () => {
    expect(VOICE_TEST_COMMANDS).toHaveLength(30);
    expect(VOICE_TEST_COMMANDS.filter((c) => c.lang === 'en')).toHaveLength(10);
    expect(VOICE_TEST_COMMANDS.filter((c) => c.lang === 'hi')).toHaveLength(10);
    expect(VOICE_TEST_COMMANDS.filter((c) => c.lang === 'hinglish')).toHaveLength(10);
  });
});
