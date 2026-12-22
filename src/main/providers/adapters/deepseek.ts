import { OpenAICompatAdapter, type OpenAICompatOptions } from './openaiCompat';

export const DEEPSEEK_DEFAULT_BASE_URL = 'https://api.deepseek.com';

/**
 * DeepSeek OpenAI-compatible preset (Phase 4 Stage 1.2).
 * Treats discovered models as text-only unless live probing confirms vision.
 */
export class DeepSeekAdapter extends OpenAICompatAdapter {
  constructor(
    options: Omit<OpenAICompatOptions, 'id' | 'baseUrl' | 'supportsTranscribe'> & {
      baseUrl?: string;
    },
  ) {
    super({
      ...options,
      id: 'deepseek',
      baseUrl: options.baseUrl ?? DEEPSEEK_DEFAULT_BASE_URL,
      supportsTranscribe: false,
      requireApiKey: true,
    });
  }
}
