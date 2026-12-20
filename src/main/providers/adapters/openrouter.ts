import { OpenAICompatAdapter } from './openaiCompat';

export interface OpenRouterAdapterOptions {
  getApiKey: () => string | undefined;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export class OpenRouterAdapter extends OpenAICompatAdapter {
  constructor(options: OpenRouterAdapterOptions) {
    super({
      id: 'openrouter',
      baseUrl: options.baseUrl ?? 'https://openrouter.ai/api/v1',
      getApiKey: options.getApiKey,
      fetchFn: options.fetchFn,
      timeoutMs: options.timeoutMs ?? 30000,
      supportsTranscribe: false,
      requireApiKey: true,
      modelsPageSize: 1000,
      defaultHeaders: {
        'HTTP-Referer': 'https://saathi.local',
        'X-Title': 'Saathi Desktop Assistant',
      },
    });
  }
}
