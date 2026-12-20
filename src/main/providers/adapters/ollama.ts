import {
  classifyHttpError,
  normalizeThrownError,
} from '../errors';
import {
  inferCapabilitiesFromModelId,
  type ChatRequest,
  type ChatResponse,
  type HealthStatus,
  type ModelInfo,
  type ProviderAdapter,
} from '../types';
import { OpenAICompatAdapter } from './openaiCompat';

export interface OllamaAdapterOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface OllamaTagsResponse {
  models?: Array<{ name: string; size?: number }>;
}

export class OllamaAdapter implements ProviderAdapter {
  readonly id = 'ollama' as const;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly openaiCompat: OpenAICompatAdapter;

  constructor(options: OllamaAdapterOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'http://localhost:11434').replace(/\/$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.openaiCompat = new OpenAICompatAdapter({
      id: 'ollama',
      baseUrl: `${this.baseUrl}/v1`,
      getApiKey: () => undefined,
      fetchFn: this.fetchFn,
      timeoutMs: options.timeoutMs ?? 60000,
      supportsTranscribe: false,
      requireApiKey: false,
    });
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    try {
      const res = await this.fetchFn(`${this.baseUrl}/api/tags`, { method: 'GET', signal });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw classifyHttpError(this.id, res.status, text, res.headers.get('retry-after'));
      }
      const data = (await res.json()) as OllamaTagsResponse;
      return (data.models ?? []).map((m) => ({
        id: m.name,
        providerId: 'ollama' as const,
        name: `${m.name} (local)`,
        capabilities: inferCapabilitiesFromModelId(m.name),
        priceTier: 'free' as const,
        latencyTier: 'slow' as const,
        source: 'discovered' as const,
      }));
    } catch (err) {
      throw normalizeThrownError(this.id, err);
    }
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    return this.openaiCompat.chat(req);
  }

  async health(signal?: AbortSignal): Promise<HealthStatus> {
    const start = Date.now();
    try {
      await this.listModels(signal);
      return {
        ok: true,
        providerId: 'ollama',
        latencyMs: Date.now() - start,
        message: 'Local Ollama reachable',
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      const normalized = normalizeThrownError(this.id, err);
      return {
        ok: false,
        providerId: 'ollama',
        latencyMs: Date.now() - start,
        message: normalized.message,
        checkedAt: new Date().toISOString(),
      };
    }
  }
}
