import type { AgentLanguage } from '../../shared/types';
import type { ProviderRouter } from '../providers/router';
import type { AudioInput, Transcript } from '../providers/types';

export interface SttResult {
  transcript: Transcript | null;
  fallbackToTyped: boolean;
  reason?: string;
}

export class SttService {
  constructor(private readonly router: ProviderRouter) {}

  async transcribe(
    audio: AudioInput,
    options: { language?: AgentLanguage; prompt?: string; signal?: AbortSignal } = {},
  ): Promise<SttResult> {
    if (audio.data.byteLength === 0) {
      return {
        transcript: null,
        fallbackToTyped: true,
        reason: 'Empty audio buffer captured; prompt user for typed input.',
      };
    }

    try {
      const transcript = await this.router.transcribe(audio, {
        language: options.language ?? 'auto',
        prompt: options.prompt,
        signal: options.signal,
      });
      if (!transcript.text.trim()) {
        return {
          transcript: null,
          fallbackToTyped: true,
          reason: 'No speech detected in transcript.',
        };
      }
      return { transcript, fallbackToTyped: false };
    } catch (err) {
      return {
        transcript: null,
        fallbackToTyped: true,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
