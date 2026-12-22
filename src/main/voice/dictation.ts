import type { ProviderRouter } from '../providers/router';
import type { AudioInput } from '../providers/types';

export type DictationStyle = 'raw' | 'professional_english' | 'hindi' | 'short';

export interface DictationResult {
  rawTranscript: string;
  finalText: string;
  style: DictationStyle;
  providerId: string;
  latencyMs: number;
}

/**
 * Hinglish dictation mode (NOT an agent):
 * audio -> STT (Groq Whisper first via router) -> optional rewrite -> clipboard paste.
 */
export async function runDictation(params: {
  audio: AudioInput;
  router: ProviderRouter;
  style?: DictationStyle;
  pasteFn?: (text: string) => Promise<void>;
  signal?: AbortSignal;
}): Promise<DictationResult> {
  const started = Date.now();
  const style: DictationStyle = params.style ?? 'raw';
  const transcript = await params.router.transcribe(params.audio, {
    language: 'auto',
    signal: params.signal,
  });

  let finalText = transcript.text.trim();
  if (style !== 'raw' && finalText) {
    const instruction =
      style === 'professional_english'
        ? 'Rewrite the following Hinglish/English/Hindi dictation into clear, concise professional English. Output ONLY the rewritten text.'
        : style === 'hindi'
          ? 'Rewrite the following dictation into natural Hindi (Devanagari script). Output ONLY the rewritten text.'
          : 'Make the following dictation shorter and clearer in the same language. Output ONLY the shortened text.';
    const rewritten = await params.router.chat('text', {
      messages: [
        { role: 'system', content: instruction },
        { role: 'user', content: finalText },
      ],
      maxTokens: 300,
      signal: params.signal,
    });
    if (rewritten.text.trim()) {
      finalText = rewritten.text.trim();
    }
  }

  if (params.pasteFn && finalText) {
    await params.pasteFn(finalText);
  }

  return {
    rawTranscript: transcript.text,
    finalText,
    style,
    providerId: transcript.providerId,
    latencyMs: Date.now() - started,
  };
}
