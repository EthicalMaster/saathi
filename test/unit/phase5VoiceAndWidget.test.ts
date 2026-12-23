import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import defaultConfig from '../../config/providers.default.json';
import type { AppConfig } from '../../src/shared/schemas';
import { clampWidgetBounds, WIDGET_GEOMETRY } from '../../src/shared/widgetGeometry';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import {
  buildGeminiTtsPrompt,
  detectSpeechLanguage,
  shapeTextForSpeech,
  TtsDiskCache,
  VOICE_PERSONAS,
} from '../../src/main/voice/personas';
import { TtsService, type TtsBackend } from '../../src/main/voice/tts';

const tmpDirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-p5-'));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('Phase 5: Fixed Widget Geometry, Personas, Gemini TTS Cache & Fallback Chain', () => {
  it('enforces exact fixed DIP widget dimensions and clamps strictly inside workArea', () => {
    const wa = { x: 0, y: 0, width: 1280, height: 720 };
    const topLeft = clampWidgetBounds(-40, -10, WIDGET_GEOMETRY.orb.width, WIDGET_GEOMETRY.orb.height, wa, 12);
    expect(topLeft).toEqual({ x: 12, y: 12, width: 48, height: 48 });

    const bottomRight = clampWidgetBounds(9999, 9999, WIDGET_GEOMETRY.bar.width, WIDGET_GEOMETRY.bar.height, wa, 12);
    expect(bottomRight.width).toBe(380);
    expect(bottomRight.height).toBe(56);
    expect(bottomRight.x + bottomRight.width).toBeLessThanOrEqual(1280 - 12);
    expect(bottomRight.y + bottomRight.height).toBeLessThanOrEqual(720 - 12);
  });

  it('detects speech language, shapes text to <=2 sentences without paths/URLs, and builds persona style prompts', () => {
    expect(detectSpeechLanguage('नमस्ते, मैं साथी हूँ।')).toBe('hi');
    expect(detectSpeechLanguage('Theek hai, notepad kholo')).toBe('hinglish');
    expect(detectSpeechLanguage('Good evening, everything is ready.')).toBe('en');

    const shaped = shapeTextForSpeech('Done! Saved C:\\Users\\test\\note.txt and https://example.com. Third sentence ignored.');
    expect(shaped).not.toContain('C:\\');
    expect(shaped).not.toContain('https://');
    expect(shaped.split(/[.!?]\s+/).length).toBeLessThanOrEqual(2);

    const prompt = buildGeminiTtsPrompt('Theek hai', VOICE_PERSONAS['saathi-pro'], 'hinglish');
    expect(prompt).toContain('Hinglish');
    expect(prompt).toContain('calm, confident');
  });

  it('uses Gemini TTS -> disk cache -> Windows Indian fallback and honors per-language voice choices', async () => {
    const dir = makeTmp();
    const router = new ProviderRouter({
      adapters: new Map(),
      registry: new ModelRegistry(),
      getConfig: () => structuredClone(defaultConfig) as unknown as AppConfig,
    });
    const fakeWav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(60, 2)]);
    let geminiCalls = 0;
    let lastVoice = '';
    const nativeBackend: TtsBackend = {
      async speakNative(_text, voiceHint) {
        return { voice: voiceHint || 'Microsoft Heera - English (India)' };
      },
      stop() {},
    };

    const tts = new TtsService(router, nativeBackend, {
      cacheDir: dir,
      synthesizeGemini: async (_prompt, opts) => {
        geminiCalls++;
        lastVoice = opts.voice;
        return { data: fakeWav, mimeType: 'audio/wav', model: opts.model };
      },
    });

    // 1. First call uses Gemini TTS and honors saved per-language voice
    const first = await tts.synthesize('Theek hai, ho gaya.', {
      language: 'hinglish',
      persona: 'saathi-pro',
      perLanguageVoices: { hinglish: 'Fenrir' },
    });
    expect(first.mode).toBe('provider');
    expect(first.voiceUsed.engine).toBe('gemini-tts');
    expect(lastVoice).toBe('Fenrir');
    expect(geminiCalls).toBe(1);

    // 2. Second identical call hits disk cache (0 API calls)
    const cached = await tts.synthesize('Theek hai, ho gaya.', {
      language: 'hinglish',
      persona: 'saathi-pro',
      perLanguageVoices: { hinglish: 'Fenrir' },
    });
    expect(cached.mode).toBe('cache');
    expect(cached.voiceUsed.engine).toBe('cache');
    expect(geminiCalls).toBe(1);

    // 3. When Gemini fails, falls back to Windows Indian voice (never en-GB/en-US)
    const failingTts = new TtsService(router, nativeBackend, {
      synthesizeGemini: async () => {
        throw new Error('HTTP 429 quota exceeded');
      },
    });
    const fb = await failingTts.synthesize('Hello, how can I help?', {
      language: 'en',
      persona: 'saathi-pro',
    });
    expect(fb.mode).toBe('os-native');
    expect(fb.voiceUsed.engine).toBe('windows-sapi');
    expect(fb.voiceUsed.voice).toMatch(/Ravi|Heera/i);
    expect(fb.voiceUsed.fallbackReason).toBeTruthy();

    // Direct cache verification
    const dc = new TtsDiskCache(dir);
    expect(dc.get('saathi-pro', 'Fenrir', 'hinglish', 'Theek hai, ho gaya.')).not.toBeNull();
  });
});
