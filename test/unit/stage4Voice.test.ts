import { describe, expect, it } from 'vitest';
import {
  AUTO_IDLE_STANDBY_MS,
  filterWhisperHallucination,
  isSelfTtsEcho,
  isVoiceStopPhrase,
  shortenSpeechReply,
  VoiceStateMachine,
} from '../../src/main/voice/autoVoice';

describe('Stage 4 Auto Voice Mode, Filters, Echo Gate & Stop Controls', () => {
  it('filters Whisper silence hallucinations, keyboard-noise artifacts, and tiny <400ms blips', () => {
    expect(filterWhisperHallucination({ text: 'thank you', durationMs: 1200 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'Thanks for watching.', durationMs: 1200 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: '.', durationMs: 1200 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: '...', durationMs: 1200 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'Али! Али!', durationMs: 1200, language: 'auto' }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: "I I don't know.", durationMs: 1200 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: "I don't know.", durationMs: 1200 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'open notepad', durationMs: 250 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'hello hello hello hello', durationMs: 1500 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'open notepad', noSpeechProb: 0.65 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'open notepad', avgLogProb: -1.15 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'open notepad', compressionRatio: 2.8 }).keep).toBe(false);
    expect(filterWhisperHallucination({ text: 'idle mein tic tac toe banao', durationMs: 1400, noSpeechProb: 0.1, avgLogProb: -0.2 }).keep).toBe(true);
    expect(filterWhisperHallucination({ text: 'नोटपैड खोलो', durationMs: 1200, language: 'auto' }).keep).toBe(true);
    expect(filterWhisperHallucination({ text: 'open notepad', durationMs: 900, noSpeechProb: 0.1, avgLogProb: -0.2, compressionRatio: 1.1 }).keep).toBe(true);
  });

  it('detects highest-priority stop/barge-in phrases in English, Hindi, and Hinglish', () => {
    for (const phrase of ['ruko', 'stop', 'chup', 'band karo', 'cancel', 'Saathi, ruko', 'रोको', 'बंद करो']) {
      expect(isVoiceStopPhrase(phrase)).toBe(true);
    }
    expect(isVoiceStopPhrase('notepad band karo')).toBe(false);
  });

  it('gates self-TTS echo while still allowing voice stop barge-in', () => {
    const spoken = 'Notepad khol diya hai. Kya aur madad chahiye?';
    expect(isSelfTtsEcho('Notepad khol diya hai', spoken)).toBe(true);
    expect(isSelfTtsEcho('ruko', spoken)).toBe(false);
    expect(isSelfTtsEcho('volume badhao', spoken)).toBe(false);
  });

  it('shortens replies to at most 2 concise sentences', () => {
    expect(shortenSpeechReply('First done. Second ready. Third skipped. Fourth skipped.')).toBe(
      'First done. Second ready.',
    );
  });

  it('runs VoiceStateMachine transitions, mute, emergency stop, and 20s idle standby', () => {
    const vm = new VoiceStateMachine('auto');
    vm.transition('speaking');
    vm.setLastSpokenText('Opening Notepad now.');

    // Drops normal speech while speaking (echo protection)
    expect(vm.shouldAcceptTranscript({ text: 'opening notepad now', durationMs: 900 }).action).toBe('drop');
    // Allows stop barge-in even while speaking!
    expect(vm.shouldAcceptTranscript({ text: 'ruko', durationMs: 500 }).action).toBe('stop');

    vm.emergencyStop();
    expect(vm.getState()).toBe('idle');

    vm.transition('listening');
    expect(vm.shouldAcceptTranscript({ text: 'calculator kholo', durationMs: 900 }).action).toBe('accept');
    expect(vm.checkIdleTimeout(Date.now() + AUTO_IDLE_STANDBY_MS + 100)).toBe(true);
    expect(vm.getState()).toBe('idle');

    vm.setMuted(true);
    expect(vm.shouldAcceptTranscript({ text: 'open chrome', durationMs: 900 }).action).toBe('drop');
  });
});
