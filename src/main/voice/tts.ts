import { execFile, type ChildProcess } from 'node:child_process';
import type { ProviderRouter } from '../providers/router';

export interface TtsBackend {
  speakNative(text: string, voiceHint?: string): Promise<void>;
  stop(): void;
}

export class OsNativeTtsBackend implements TtsBackend {
  private activeProc: ChildProcess | null = null;

  async speakNative(text: string, voiceHint?: string): Promise<void> {
    this.stop();
    const cleaned = text.trim();
    if (!cleaned) return;

    if (process.platform === 'win32') {
      const escaped = cleaned.replace(/'/g, "''");
      const voiceLine = voiceHint
        ? `$v = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Name -like '*${voiceHint.replace(/'/g, "''")}*' } | Select-Object -First 1; if ($v) { $synth.SelectVoice($v.VoiceInfo.Name) }`
        : `$v = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -in @('hi-IN','en-IN') } | Select-Object -First 1; if ($v) { $synth.SelectVoice($v.VoiceInfo.Name) }`;
      await new Promise<void>((resolve) => {
        this.activeProc = execFile(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `Add-Type -AssemblyName System.Speech; $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer; ${voiceLine}; $synth.Speak('${escaped}')`,
          ],
          () => {
            this.activeProc = null;
            resolve();
          },
        );
      });
      return;
    }

    if (process.platform === 'darwin') {
      await new Promise<void>((resolve) => {
        const args = voiceHint ? ['-v', voiceHint, cleaned] : [cleaned];
        this.activeProc = execFile('say', args, () => {
          this.activeProc = null;
          resolve();
        });
      });
    }
  }

  stop(): void {
    if (this.activeProc) {
      this.activeProc.kill();
      this.activeProc = null;
    }
  }
}

export class TtsService {
  private speaking = false;

  constructor(
    private readonly router: ProviderRouter,
    private readonly nativeBackend: TtsBackend = new OsNativeTtsBackend(),
  ) {}

  isSpeaking(): boolean {
    return this.speaking;
  }

  async speak(
    text: string,
    options: { voiceHint?: string; language?: string; signal?: AbortSignal } = {},
  ): Promise<{ mode: 'provider' | 'os-native' | 'skipped'; providerId?: string }> {
    const trimmed = text.trim();
    if (!trimmed || options.signal?.aborted) {
      return { mode: 'skipped' };
    }
    this.speaking = true;
    try {
      const out = await this.router.speak(trimmed, {
        voice: options.voiceHint,
        language: options.language,
        signal: options.signal,
      });
      return { mode: 'provider', providerId: out.providerId };
    } catch {
      if (options.signal?.aborted) return { mode: 'skipped' };
      await this.nativeBackend.speakNative(trimmed, options.voiceHint);
      return { mode: 'os-native' };
    } finally {
      this.speaking = false;
    }
  }

  stop(): void {
    this.nativeBackend.stop();
    this.speaking = false;
  }
}
