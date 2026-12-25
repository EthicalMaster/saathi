import { describe, expect, it, vi } from 'vitest';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';
import { SttService } from '../../src/main/voice/stt';
import { TtsService, type TtsBackend } from '../../src/main/voice/tts';
import { EnergyVad } from '../../src/main/voice/vad';
import { WakeEngineChain } from '../../src/main/voice/wake/chain';
import { PttWakeEngine } from '../../src/main/voice/wake/ptt';
import { TypedWakeEngine } from '../../src/main/voice/wake/typed';
import { VoskWakeEngine } from '../../src/main/voice/wake/vosk';

function makeFrame(amplitude: number, len = 160): Float32Array {
  const arr = new Float32Array(len);
  arr.fill(amplitude);
  return arr;
}

describe('Voice pipeline (VAD, STT, Wake chain, TTS)', () => {
  it('EnergyVad detects speech_start, barge_in, and speech_end', () => {
    const vad = new EnergyVad({ threshold: 0.05, silenceMs: 200, minSpeechMs: 100, minAttackMs: 0 });
    expect(vad.processFrame(makeFrame(0.0), 50).type).toBe('silence');
    expect(vad.processFrame(makeFrame(0.2), 50, true).type).toBe('barge_in');
    expect(vad.processFrame(makeFrame(0.2), 60).type).toBe('speech_start');
    expect(vad.processFrame(makeFrame(0.0), 100).type).toBe('silence');
    expect(vad.processFrame(makeFrame(0.0), 100).type).toBe('speech_end');
  });

  it('SttService transcribes fixture WAV bytes through mock router', async () => {
    const cfg = getDefaultConfig();
    cfg.chains.stt = [{ providerId: 'mock', modelId: 'mock-stt-v1' }];
    const mock = new MockAdapter({ transcriptText: 'YouTube kholo' });
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', mock]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const stt = new SttService(router);
    // Minimal RIFF/WAV header fixture bytes
    const wavBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]);
    const res = await stt.transcribe({ data: wavBytes, mimeType: 'audio/wav' });
    expect(res.fallbackToTyped).toBe(false);
    expect(res.transcript?.text).toBe('YouTube kholo');

    const empty = await stt.transcribe({ data: new Uint8Array(), mimeType: 'audio/wav' });
    expect(empty.fallbackToTyped).toBe(true);
  });

  it('WakeEngineChain degrades Vosk -> PTT -> Typed cleanly', async () => {
    const voskMissing = new VoskWakeEngine('/nonexistent/vosk/model');
    const pttOk = new PttWakeEngine(true);
    const chain1 = new WakeEngineChain([voskMissing, pttOk, new TypedWakeEngine()], true);
    const status1 = await chain1.start(() => undefined);
    expect(status1.activeEngine).toBe('ptt');
    expect(status1.availableEngines).toEqual(['ptt', 'typed']);

    const pttNoMic = new PttWakeEngine(false);
    const chain2 = new WakeEngineChain([voskMissing, pttNoMic, new TypedWakeEngine()], false);
    const status2 = await chain2.start(() => undefined);
    expect(status2.activeEngine).toBe('typed');
  });

  it('TtsService falls back to OS-native backend when provider chain has no TTS', async () => {
    const cfg = getDefaultConfig();
    cfg.chains.tts = [];
    const router = new ProviderRouter({
      adapters: new Map(),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const speakNative = vi.fn(async () => ({ voice: 'Microsoft Ravi - English (India)' }));
    const backend: TtsBackend = { speakNative, stop: vi.fn() };
    const tts = new TtsService(router, backend);
    const res = await tts.speak('Namaste');
    expect(res.mode).toBe('os-native');
    expect(speakNative).toHaveBeenCalledWith('Namaste', 'Ravi', 'en');
  });
});
