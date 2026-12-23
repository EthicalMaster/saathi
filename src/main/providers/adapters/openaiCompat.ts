import {
  classifyHttpError,
  normalizeThrownError,
  ProviderError,
} from '../errors';
import {
  MAX_PAGINATION_PAGES,
  resolveNextPage,
  type GenericPageMeta,
} from '../pagination';
import { sanitizeSchemaForOpenAI } from '../schemaSanitizer';
import {
  inferCapabilitiesFromModelId,
  type AudioInput,
  type Capability,
  type ChatMessage,
  type ChatRequest,
  type ChatResponse,
  type HealthStatus,
  type ListModelsOptions,
  type ModelInfo,
  type ProviderAdapter,
  type ProviderId,
  type ToolCall,
  type TranscribeOptions,
  type Transcript,
} from '../types';

export interface OpenAICompatOptions {
  id?: ProviderId;
  baseUrl: string;
  getApiKey: () => string | undefined;
  defaultHeaders?: Record<string, string>;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  supportsTranscribe?: boolean;
  defaultTranscribeModel?: string;
  requireApiKey?: boolean;
  /** Optional max page size query parameter (`limit`) for endpoints that support limit/offset pagination (e.g. OpenRouter max 1000). */
  modelsPageSize?: number;
  /** Optional max pages safety cap to prevent runaway pagination loops. */
  maxModelPages?: number;
}

interface OpenAIModelItem {
  id: string;
  name?: string;
  owned_by?: string;
  context_window?: number;
  context_length?: number;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
  supported_parameters?: string[];
}

interface OpenAIModelsResponse extends GenericPageMeta {
  data?: OpenAIModelItem[];
}

function inferOpenAIModelCapabilities(m: OpenAIModelItem): Capability[] {
  const fromMeta = new Set<Capability>();
  const inputs = m.architecture?.input_modalities ?? [];
  const outputs = m.architecture?.output_modalities ?? [];
  if (inputs.includes('text') || outputs.includes('text')) fromMeta.add('text');
  if (inputs.includes('image')) fromMeta.add('vision');
  if (inputs.includes('audio')) fromMeta.add('stt');
  if (outputs.includes('audio')) fromMeta.add('tts');
  const params = m.supported_parameters ?? [];
  if (params.includes('tools')) fromMeta.add('tools');
  if (params.includes('response_format') || params.includes('structured_outputs')) {
    fromMeta.add('json');
  }
  if (fromMeta.size > 0) {
    return [...fromMeta];
  }
  return inferCapabilitiesFromModelId(m.id, m.owned_by);
}

interface OpenAIChatCompletionResponse {
  model?: string;
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function toOpenAIMessages(messages: ChatMessage[]): Array<Record<string, unknown>> {
  return messages.map((msg) => {
    if (msg.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: msg.toolCallId ?? 'call_0',
        content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
      };
    }
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      return {
        role: 'assistant',
        content: typeof msg.content === 'string' ? msg.content : null,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args),
          },
        })),
      };
    }
    if (typeof msg.content === 'string') {
      return { role: msg.role, content: msg.content };
    }
    return {
      role: msg.role,
      content: msg.content.map((part) => {
        if (part.type === 'text') {
          return { type: 'text', text: part.text };
        }
        return {
          type: 'image_url',
          image_url: { url: `data:${part.mimeType};base64,${part.base64}` },
        };
      }),
    };
  });
}

function parseToolCalls(
  rawCalls:
    | Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>
    | undefined,
  providerId: ProviderId,
): ToolCall[] {
  if (!rawCalls || rawCalls.length === 0) return [];
  const parsed: ToolCall[] = [];
  for (let i = 0; i < rawCalls.length; i++) {
    const tc = rawCalls[i];
    const name = tc?.function?.name;
    if (!name) continue;
    const rawArgs = tc?.function?.arguments ?? '{}';
    let args: Record<string, unknown> = {};
    try {
      const obj: unknown = JSON.parse(rawArgs);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error('Tool arguments must be a JSON object');
      }
      args = obj as Record<string, unknown>;
    } catch (err) {
      throw new ProviderError({
        kind: 'malformed_tool_call',
        providerId,
        message: `Malformed JSON arguments for tool "${name}": ${err instanceof Error ? err.message : String(err)}`,
        retryable: false,
        cause: err,
      });
    }
    parsed.push({
      id: tc?.id ?? `call_${i}`,
      name,
      args,
      rawArgs,
    });
  }
  return parsed;
}

export class OpenAICompatAdapter implements ProviderAdapter {
  readonly id: ProviderId;
  protected readonly baseUrl: string;
  protected readonly getApiKey: () => string | undefined;
  protected readonly fetchFn: typeof fetch;
  protected readonly defaultHeaders: Record<string, string>;
  protected readonly timeoutMs: number;
  protected readonly supportsTranscribe: boolean;
  protected readonly defaultTranscribeModel: string;
  protected readonly requireApiKey: boolean;
  protected readonly modelsPageSize?: number;
  protected readonly maxModelPages: number;

  constructor(options: OpenAICompatOptions) {
    this.id = options.id ?? 'openai-compat';
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getApiKey = options.getApiKey;
    this.fetchFn = options.fetchFn ?? fetch;
    this.defaultHeaders = options.defaultHeaders ?? {};
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.supportsTranscribe = options.supportsTranscribe ?? true;
    this.defaultTranscribeModel = options.defaultTranscribeModel ?? 'whisper-1';
    this.requireApiKey = options.requireApiKey ?? true;
    this.modelsPageSize = options.modelsPageSize;
    this.maxModelPages = options.maxModelPages ?? MAX_PAGINATION_PAGES;
  }

  protected buildHeaders(contentType?: string): Record<string, string> {
    const key = this.getApiKey();
    if (this.requireApiKey && !key) {
      throw new ProviderError({
        kind: 'auth',
        providerId: this.id,
        statusCode: 401,
        message: `${this.id} API key is not configured`,
        retryable: false,
      });
    }
    const headers: Record<string, string> = { ...this.defaultHeaders };
    if (key) {
      headers['Authorization'] = `Bearer ${key}`;
    }
    if (contentType) {
      headers['Content-Type'] = contentType;
    }
    return headers;
  }

  protected withTimeout(signal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      },
    };
  }

  async listModels(signal?: AbortSignal, opts?: ListModelsOptions): Promise<ModelInfo[]> {
    const modelsEndpoint = `${this.baseUrl}/models`;
    const initialUrl = new URL(modelsEndpoint);
    if (this.modelsPageSize !== undefined) {
      initialUrl.searchParams.set('limit', String(this.modelsPageSize));
      initialUrl.searchParams.set('offset', '0');
    }

    const byId = new Map<string, ModelInfo>();
    const seenTokens = new Set<string>();
    let currentUrl: string | undefined = initialUrl.toString();
    let offset = this.modelsPageSize !== undefined ? 0 : undefined;

    for (let page = 1; currentUrl && page <= this.maxModelPages; page++) {
      const { signal: reqSignal, cleanup } = this.withTimeout(signal);
      try {
        const res = await this.fetchFn(currentUrl, {
          method: 'GET',
          headers: this.buildHeaders(),
          signal: reqSignal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw classifyHttpError(this.id, res.status, text, res.headers.get('retry-after'));
        }
        const json = (await res.json()) as OpenAIModelsResponse;
        const pageItems = json.data ?? [];
        for (const m of pageItems) {
          if (!m?.id) continue;
          byId.set(m.id, {
            id: m.id,
            providerId: this.id,
            name: m.name ?? m.id,
            capabilities: inferOpenAIModelCapabilities(m),
            contextWindow: m.context_window ?? m.context_length,
            priceTier: m.id.includes(':free') ? 'free' : undefined,
            source: 'discovered' as const,
          });
        }
        opts?.onPage?.(page, byId.size);

        const next = resolveNextPage({
          baseUrl: modelsEndpoint,
          currentUrl,
          meta: json,
          linkHeader: res.headers.get('link'),
          pageItemCount: pageItems.length,
          accumulatedCount: byId.size,
          limitParam: this.modelsPageSize,
          offsetParam: offset,
        });
        if (!next || seenTokens.has(next.tokenKey)) {
          break;
        }
        seenTokens.add(next.tokenKey);
        currentUrl = next.url;
        if (offset !== undefined) {
          offset += pageItems.length;
        }
      } catch (err) {
        throw normalizeThrownError(this.id, err);
      } finally {
        cleanup();
      }
    }

    return [...byId.values()];
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const { signal: reqSignal, cleanup } = this.withTimeout(req.signal);
    try {
      const body: Record<string, unknown> = {
        model: req.model,
        messages: toOpenAIMessages(req.messages),
      };
      if (req.temperature !== undefined) body['temperature'] = req.temperature;
      if (req.maxTokens !== undefined) body['max_tokens'] = req.maxTokens;
      if (req.responseFormat === 'json') {
        body['response_format'] = { type: 'json_object' };
      }
      if (req.tools && req.tools.length > 0) {
        body['tools'] = req.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: sanitizeSchemaForOpenAI(t.parameters),
          },
        }));
        body['tool_choice'] = req.toolChoice ?? 'auto';
      }

      const useStream = Boolean(req.onToken && (!req.tools || req.tools.length === 0));
      if (useStream) {
        body['stream'] = true;
      }

      const res = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.buildHeaders('application/json'),
        body: JSON.stringify(body),
        signal: reqSignal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw classifyHttpError(this.id, res.status, text, res.headers.get('retry-after'));
      }

      if (useStream && res.body) {
        return await this.consumeStream(res, req);
      }

      const data = (await res.json()) as OpenAIChatCompletionResponse;
      const choice = data.choices?.[0];
      const message = choice?.message;
      const toolCalls = parseToolCalls(message?.tool_calls, this.id);
      const text = message?.content ?? '';

      if (!text.trim() && toolCalls.length === 0) {
        throw new ProviderError({
          kind: 'empty_output',
          providerId: this.id,
          message: `${this.id} returned empty content and no tool calls`,
          retryable: false,
        });
      }

      return {
        text,
        toolCalls,
        finishReason:
          toolCalls.length > 0
            ? 'tool_calls'
            : choice?.finish_reason === 'length'
              ? 'length'
              : 'stop',
        usage: data.usage
          ? {
              promptTokens: data.usage.prompt_tokens,
              completionTokens: data.usage.completion_tokens,
              totalTokens: data.usage.total_tokens,
            }
          : undefined,
        model: data.model ?? req.model,
        providerId: this.id,
        raw: data,
      };
    } catch (err) {
      throw normalizeThrownError(this.id, err);
    } finally {
      cleanup();
    }
  }

  private async consumeStream(res: Response, req: ChatRequest): Promise<ChatResponse> {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            text += delta;
            req.onToken?.(delta);
          }
        } catch {
          // Ignore malformed SSE keep-alive lines
        }
      }
    }
    return {
      text,
      toolCalls: [],
      finishReason: 'stop',
      model: req.model,
      providerId: this.id,
    };
  }

  async transcribe(audio: AudioInput, opts?: TranscribeOptions): Promise<Transcript> {
    if (!this.supportsTranscribe) {
      throw new ProviderError({
        kind: 'bad_request',
        providerId: this.id,
        message: `${this.id} does not support transcription`,
        retryable: false,
      });
    }
    const { signal: reqSignal, cleanup } = this.withTimeout(opts?.signal);
    try {
      const form = new FormData();
      const blob = new Blob([Buffer.from(audio.data)], { type: audio.mimeType });
      form.append('file', blob, audio.filename ?? 'audio.wav');
      form.append('model', opts?.model ?? this.defaultTranscribeModel);
      form.append('response_format', 'verbose_json');
      if (opts?.language && opts.language !== 'auto') {
        const lang = opts.language === 'hinglish' ? 'hi' : opts.language;
        form.append('language', lang);
      }
      if (opts?.prompt) {
        form.append('prompt', opts.prompt);
      }

      const res = await this.fetchFn(`${this.baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: form,
        signal: reqSignal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw classifyHttpError(this.id, res.status, text, res.headers.get('retry-after'));
      }
      const data = (await res.json()) as {
        text?: string;
        language?: string;
        segments?: Array<{
          no_speech_prob?: number;
          avg_logprob?: number;
          compression_ratio?: number;
        }>;
      };
      const segments = Array.isArray(data.segments) ? data.segments : [];
      const noSpeechVals = segments
        .map((s) => s.no_speech_prob)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const logProbVals = segments
        .map((s) => s.avg_logprob)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const compVals = segments
        .map((s) => s.compression_ratio)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const avg = (arr: number[]) =>
        arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : undefined;
      return {
        text: data.text ?? '',
        language: data.language ?? opts?.language,
        noSpeechProb: avg(noSpeechVals),
        avgLogProb: avg(logProbVals),
        compressionRatio: compVals.length > 0 ? Math.max(...compVals) : undefined,
        providerId: this.id,
        model: opts?.model ?? this.defaultTranscribeModel,
      };
    } catch (err) {
      throw normalizeThrownError(this.id, err);
    } finally {
      cleanup();
    }
  }

  async health(signal?: AbortSignal): Promise<HealthStatus> {
    const start = Date.now();
    try {
      await this.listModels(signal);
      return {
        ok: true,
        providerId: this.id,
        latencyMs: Date.now() - start,
        message: 'Connected',
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      const normalized = normalizeThrownError(this.id, err);
      return {
        ok: false,
        providerId: this.id,
        latencyMs: Date.now() - start,
        message: normalized.message,
        needsAuth: normalized.kind === 'auth',
        checkedAt: new Date().toISOString(),
      };
    }
  }
}
