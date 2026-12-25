import { execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { VoiceUsedInfo } from '../../shared/types';
import type { ProviderRouter } from '../providers/router';
import {
  CannedSpeechCache,
  hinglishToDevanagariSpeech,
  normalizeTextForSpeech,
} from './indianVoice';
import {
  buildGeminiTtsPrompt,
  detectSpeechLanguage,
  shapeTextForSpeech,
  TtsDiskCache,
  VOICE_PERSONAS,
  type SpeechLang,
  type VoicePersonaId,
} from './personas';
import { presentUserMessage } from '../services/presentation';

export interface TtsBackend {
  speakNative(text: string, voiceHint?: string, lang?: SpeechLang): Promise<{ voice: string }>;
  stop(): void;
}

/**
 * Last-resort Windows/macOS speech backend strictly preferring Indian voices:
 * hi-IN for Hindi Devanagari, en-IN for English/Roman Hinglish.
 * Never picks en-GB or en-US when any Indian voice exists.
 */
export class OsNativeTtsBackend implements TtsBackend {
  private activeProc: ChildProcess | null = null;

  async speakNative(
    text: string,
    voiceHint?: string,
    lang: SpeechLang = 'en',
  ): Promise<{ voice: string }> {
    this.stop();
    const cleaned = text.trim();
    if (!cleaned) return { voice: 'none' };

    if (process.platform === 'win32') {
      const escaped = cleaned.replace(/'/g, "''");
      const targetCultures = lang === 'hi' ? `@('hi-IN','en-IN')` : `@('en-IN','hi-IN')`;
      const hintFilter = voiceHint
        ? `$v = $installed | Where-Object { $_.VoiceInfo.Name -like '*${voiceHint.replace(/'/g, "''")}*' } | Select-Object -First 1; `
        : '';
      const ps = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$installed = $synth.GetInstalledVoices()
$v = $null
${hintFilter}if (-not $v) { foreach ($c in ${targetCultures}) { $v = $installed | Where-Object { $_.VoiceInfo.Culture.Name -eq $c } | Select-Object -First 1; if ($v) { break } } }
if ($v) { $synth.SelectVoice($v.VoiceInfo.Name); Write-Output $v.VoiceInfo.Name } else { Write-Output $synth.Voice.Name }
$synth.Speak('${escaped}')
`;
      return new Promise<{ voice: string }>((resolve) => {
        this.activeProc = execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', ps],
          (_err, stdout) => {
            this.activeProc = null;
            resolve({ voice: stdout.trim().split('\n')[0]?.trim() || voiceHint || 'windows-default' });
          },
        );
      });
    }

    if (process.platform === 'darwin') {
      return new Promise<{ voice: string }>((resolve) => {
        const args = voiceHint ? ['-v', voiceHint, cleaned] : [cleaned];
        this.activeProc = execFile('say', args, () => {
          this.activeProc = null;
          resolve({ voice: voiceHint || 'macos-default' });
        });
      });
    }

    return { voice: 'none' };
  }

  stop(): void {
    if (this.activeProc) {
      this.activeProc.kill();
      this.activeProc = null;
    }
  }
}

export interface SpeakResult {
  mode: 'provider' | 'cache' | 'os-native' | 'skipped';
  providerId?: string;
  wavBuffer?: Buffer;
  voiceUsed: VoiceUsedInfo;
}

export interface TtsServiceOptions {
  cacheDir?: string;
  playWav?: (wav: Buffer, meta: VoiceUsedInfo) => Promise<{ rms: number }>;
  onVoiceUsed?: (info: VoiceUsedInfo) => void;
  saveAudioDir?: () => string | undefined;
  synthesizeGemini?: (
    prompt: string,
    opts: { voice: string; model: string; signal?: AbortSignal },
  ) => Promise<{ data: Buffer; mimeType: string; model: string }>;
}

export class TtsService {
  private speaking = false;
  readonly cache = new CannedSpeechCache();
  private readonly diskCache?: TtsDiskCache;

  constructor(
    private readonly router: ProviderRouter,
    private readonly nativeBackend: TtsBackend = new OsNativeTtsBackend(),
    private readonly opts: TtsServiceOptions = {},
  ) {
    if (opts.cacheDir) {
      this.diskCache = new TtsDiskCache(opts.cacheDir);
    }
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  async synthesize(
    text: string,
    options: {
      voiceHint?: string;
      perLanguageVoices?: { hi?: string; hinglish?: string; en?: string };
      language?: string;
      persona?: VoicePersonaId;
      ttsEngine?: 'auto' | 'gemini' | 'os';
      ttsModel?: string;
      signal?: AbortSignal;
      saveLabel?: string;
    } = {},
  ): Promise<SpeakResult> {
    const t0 = Date.now();
    const safeText = presentUserMessage(text, {
      language:
        options.language === 'hi' || options.language === 'hinglish' || options.language === 'en'
          ? options.language
          : 'hinglish',
    });
    const shaped = shapeTextForSpeech(safeText, 2) || normalizeTextForSpeech(safeText);
    const detectedLang: SpeechLang =
      options.language === 'hi' || options.language === 'hinglish' || options.language === 'en'
        ? options.language
        : detectSpeechLanguage(text);
    const personaId: VoicePersonaId = options.persona ?? 'saathi-pro';
    const persona = VOICE_PERSONAS[personaId];
    const savedLangVoice = options.perLanguageVoices?.[detectedLang];
    const chosenGeminiVoice = savedLangVoice || persona.geminiVoice;
    const ttsModel = options.ttsModel ?? 'gemini-3.8-flash-lite-tts';
    const enginePref = options.ttsEngine ?? 'auto';

    if (!shaped || options.signal?.aborted) {
      return {
        mode: 'skipped',
        voiceUsed: { engine: 'none', voice: 'none', lang: detectedLang, persona: personaId },
      };
    }

    const maybeSaveWav = (wav: Buffer): string | undefined => {
      const saveDir = this.opts.saveAudioDir?.();
      if (!saveDir) return undefined;
      try {
        fs.mkdirSync(saveDir, { recursive: true });
        const safe = (options.saveLabel ?? `reply_${detectedLang}_${Date.now()}`).replace(/[^a-z0-9_-]/gi, '_');
        const outPath = path.join(saveDir, `${safe}.wav`);
        fs.writeFileSync(outPath, wav);
        return outPath;
      } catch {
        return undefined;
      }
    };

    // 1. Disk cache check (instant playback for repeated replies & acks)
    if (enginePref !== 'os' && this.diskCache) {
      const cached = this.diskCache.get(personaId, chosenGeminiVoice, detectedLang, shaped);
      if (cached) {
        const savedWavPath = maybeSaveWav(cached);
        const info: VoiceUsedInfo = {
          engine: 'cache',
          voice: `${persona.label} (${chosenGeminiVoice})`,
          lang: detectedLang,
          persona: personaId,
          latencyMs: Date.now() - t0,
          savedWavPath,
        };
        return { mode: 'cache', providerId: 'cache', wavBuffer: cached, voiceUsed: info };
      }
    }

    // 2. Gemini TTS (primary cloud neural speech w/ style + accent instructions)
    let fallbackReason: string | undefined;
    if (enginePref !== 'os') {
      try {
        const prompt = buildGeminiTtsPrompt(shaped, persona, detectedLang);
        let wavBuf: Buffer;
        if (this.opts.synthesizeGemini) {
          const out = await this.opts.synthesizeGemini(prompt, {
            voice: chosenGeminiVoice,
            model: ttsModel,
            signal: options.signal,
          });
          wavBuf = Buffer.from(out.data);
        } else {
          const out = await this.router.speak(prompt, {
            voice: chosenGeminiVoice,
            model: ttsModel,
            language: detectedLang,
            signal: options.signal,
          });
          wavBuf = Buffer.from(out.data);
        }
        if (wavBuf.length > 44) {
          this.diskCache?.set(personaId, chosenGeminiVoice, detectedLang, shaped, wavBuf);
          const savedWavPath = maybeSaveWav(wavBuf);
          const info: VoiceUsedInfo = {
            engine: 'gemini-tts',
            voice: `${ttsModel} / ${chosenGeminiVoice}`,
            lang: detectedLang,
            persona: personaId,
            latencyMs: Date.now() - t0,
            savedWavPath,
          };
          return { mode: 'provider', providerId: 'gemini', wavBuffer: wavBuf, voiceUsed: info };
        }
        fallbackReason = 'Gemini TTS returned empty audio';
      } catch (err) {
        fallbackReason = err instanceof Error ? err.message.slice(0, 120) : 'Gemini TTS unavailable';
      }
    }

    // 3. Windows / OS Indian voice fallback (NEVER en-GB / en-US if Indian voice exists)
    if (options.signal?.aborted) {
      return {
        mode: 'skipped',
        voiceUsed: { engine: 'none', voice: 'none', lang: detectedLang, persona: personaId },
      };
    }
    const osVoicePref =
      savedLangVoice ||
      options.voiceHint ||
      (detectedLang === 'hi' ? persona.osFallbackHi[0] : persona.osFallbackEnIn[0]);
    const info: VoiceUsedInfo = {
      engine: 'windows-sapi',
      voice: osVoicePref ?? (detectedLang === 'hi' ? 'hi-IN' : 'en-IN'),
      lang: detectedLang,
      persona: personaId,
      latencyMs: Date.now() - t0,
      fallbackReason,
    };
    return { mode: 'os-native', voiceUsed: info };
  }

  async speak(
    text: string,
    options: {
      voiceHint?: string;
      perLanguageVoices?: { hi?: string; hinglish?: string; en?: string };
      language?: string;
      persona?: VoicePersonaId;
      ttsEngine?: 'auto' | 'gemini' | 'os';
      ttsModel?: string;
      signal?: AbortSignal;
      saveLabel?: string;
    } = {},
  ): Promise<SpeakResult> {
    this.speaking = true;
    try {
      const res = await this.synthesize(text, options);
      if (res.mode === 'skipped') return res;

      if (res.wavBuffer && this.opts.playWav) {
        const { rms } = await this.opts.playWav(res.wavBuffer, res.voiceUsed);
        res.voiceUsed = { ...res.voiceUsed, rms };
        this.opts.onVoiceUsed?.(res.voiceUsed);
        return res;
      }

      if (res.mode === 'os-native') {
        const shaped = shapeTextForSpeech(text, 2) || normalizeTextForSpeech(text);
        const spoken =
          res.voiceUsed.lang === 'hinglish' && res.voiceUsed.voice.toLowerCase().includes('hi')
            ? hinglishToDevanagariSpeech(shaped)
            : shaped;
        const nativeOut = await this.nativeBackend.speakNative(
          spoken,
          res.voiceUsed.voice,
          res.voiceUsed.lang,
        );
        res.voiceUsed = { ...res.voiceUsed, voice: nativeOut.voice };
        this.opts.onVoiceUsed?.(res.voiceUsed);
        return res;
      }

      this.opts.onVoiceUsed?.(res.voiceUsed);
      return res;
    } finally {
      this.speaking = false;
    }
  }

  stop(): void {
    this.nativeBackend.stop();
    this.speaking = false;
  }
}
