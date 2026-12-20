import { OpenAICompatAdapter } from './openaiCompat';

export interface GroqAdapterOptions {
  getApiKey: () => string | undefined;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export class GroqAdapter extends OpenAICompatAdapter {
  constructor(options: GroqAdapterOptions) {
    super({
      id: 'groq',
      baseUrl: options.baseUrl ?? 'https://api.groq.com/openai/v1',
      getApiKey: options.getApiKey,
      fetchFn: options.fetchFn,
      timeoutMs: options.timeoutMs ?? 30000,
      supportsTranscribe: true,
      defaultTranscribeModel: 'whisper-large-v3-turbo',
      requireApiKey: true,
    });
  }
}
