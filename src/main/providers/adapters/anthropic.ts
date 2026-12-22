import {
  classifyHttpError,
  normalizeThrownError,
  ProviderError,
} from '../errors';
import { MAX_PAGINATION_PAGES } from '../pagination';
import { sanitizeSchemaForAnthropic } from '../schemaSanitizer';
import {
  inferCapabilitiesFromModelId,
  type ChatMessage,
  type ChatRequest,
  type ChatResponse,
  type HealthStatus,
  type ListModelsOptions,
  type ModelInfo,
  type ProviderAdapter,
  type ToolCall,
} from '../types';

export const ANTHROPIC_API_VERSION = '2023-06-01';
export const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com';

export interface AnthropicAdapterOptions {
  getApiKey: () => string | undefined;
  baseUrl?: string;
  apiVersion?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  enablePromptCache?: boolean;
}

interface AnthropicModelsPage {
  data?: Array<{
    id: string;
    display_name?: string;
    type?: string;
    created_at?: string;
  }>;
  has_more?: boolean;
  last_id?: string | null;
}

interface AnthropicMessageBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

interface AnthropicMessageResponse {
  id?: string;
  model?: string;
  stop_reason?: string;
  content?: AnthropicMessageBlock[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
}

function toAnthropicPayload(
  messages: ChatMessage[],
  enablePromptCache: boolean,
): { system?: Array<{ type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }>; messages: Array<Record<string, unknown>> } {
  const systemTexts: string[] = [];
  const outMessages: Array<Record<string, unknown>> = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      const txt = typeof msg.content === 'string'
        ? msg.content
        : msg.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
      if (txt.trim()) systemTexts.push(txt);
      continue;
    }

    if (msg.role === 'tool') {
      const resultContent = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
      outMessages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: msg.toolCallId ?? 'toolu_0',
            content: resultContent,
          },
        ],
      });
      continue;
    }

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const blocks: Array<Record<string, unknown>> = [];
      if (typeof msg.content === 'string' && msg.content.trim()) {
        blocks.push({ type: 'text', text: msg.content });
      }
      for (const tc of msg.toolCalls) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: tc.args,
        });
      }
      outMessages.push({ role: 'assistant', content: blocks });
      continue;
    }

    if (typeof msg.content === 'string') {
      outMessages.push({ role: msg.role, content: msg.content });
      continue;
    }

    const parts = msg.content.map((part) => {
      if (part.type === 'text') {
        return { type: 'text', text: part.text };
      }
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: part.mimeType,
          data: part.base64,
        },
      };
    });
    outMessages.push({ role: msg.role, content: parts });
  }

  const system =
    systemTexts.length > 0
      ? [
          {
            type: 'text' as const,
            text: systemTexts.join('\n\n'),
            ...(enablePromptCache ? { cache_control: { type: 'ephemeral' as const } } : {}),
          },
        ]
      : undefined;

  return { system, messages: outMessages };
}

/**
 * Anthropic Messages API adapter (Phase 4 Stage 1.1).
 * Uses `x-api-key`, `anthropic-version`, prompt caching (`cache_control`),
 * cursor-paginated `/v1/models`, tool_use/tool_result blocks, vision base64,
 * SSE streaming, and 429/529 retry-after handling.
 */
export class AnthropicAdapter implements ProviderAdapter {
  readonly id = 'anthropic' as const;
  private readonly baseUrl: string;
  private readonly apiVersion: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly enablePromptCache: boolean;
  private readonly getApiKey: () => string | undefined;

  constructor(options: AnthropicAdapterOptions) {
    this.getApiKey = options.getApiKey;
    this.baseUrl = (options.baseUrl ?? ANTHROPIC_DEFAULT_BASE_URL).replace(/\/$/, '');
    this.apiVersion = options.apiVersion ?? ANTHROPIC_API_VERSION;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.enablePromptCache = options.enablePromptCache ?? true;
  }

  private buildHeaders(contentType?: string): Record<string, string> {
    const key = this.getApiKey();
    if (!key) {
      throw new ProviderError({
        kind: 'auth',
        providerId: this.id,
        statusCode: 401,
        message: 'anthropic API key is not configured',
        retryable: false,
      });
    }
    const headers: Record<string, string> = {
      'x-api-key': key,
      'anthropic-version': this.apiVersion,
    };
    if (contentType) headers['Content-Type'] = contentType;
    return headers;
  }

  private withTimeout(signal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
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
    const byId = new Map<string, ModelInfo>();
    let afterId: string | undefined;
    const seenCursors = new Set<string>();

    for (let page = 1; page <= MAX_PAGINATION_PAGES; page++) {
      const url = new URL(`${this.baseUrl}/v1/models`);
      url.searchParams.set('limit', '1000');
      if (afterId) url.searchParams.set('after_id', afterId);

      const { signal: reqSignal, cleanup } = this.withTimeout(signal);
      try {
        const res = await this.fetchFn(url.toString(), {
          method: 'GET',
          headers: this.buildHeaders(),
          signal: reqSignal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw classifyHttpError(this.id, res.status, text, res.headers.get('retry-after'));
        }
        const json = (await res.json()) as AnthropicModelsPage;
        for (const m of json.data ?? []) {
          if (!m?.id) continue;
          byId.set(m.id, {
            id: m.id,
            providerId: this.id,
            name: m.display_name ?? m.id,
            capabilities: inferCapabilitiesFromModelId(m.id, 'anthropic'),
            priceTier: 'high',
            source: 'discovered',
          });
        }
        opts?.onPage?.(page, byId.size);
        if (!json.has_more || !json.last_id || seenCursors.has(json.last_id)) break;
        seenCursors.add(json.last_id);
        afterId = json.last_id;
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
      const { system, messages } = toAnthropicPayload(req.messages, this.enablePromptCache);
      const body: Record<string, unknown> = {
        model: req.model,
        max_tokens: req.maxTokens ?? 1024,
        messages,
      };
      if (system) body['system'] = system;
      if (req.temperature !== undefined) body['temperature'] = req.temperature;
      if (req.tools && req.tools.length > 0) {
        body['tools'] = req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: sanitizeSchemaForAnthropic(t.parameters),
        }));
      }
      const useStream = Boolean(req.onToken && (!req.tools || req.tools.length === 0));
      if (useStream) body['stream'] = true;

      const res = await this.fetchFn(`${this.baseUrl}/v1/messages`, {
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

      const data = (await res.json()) as AnthropicMessageResponse;
      const blocks = data.content ?? [];
      const textParts: string[] = [];
      const toolCalls: ToolCall[] = [];

      for (const b of blocks) {
        if (b.type === 'text' && b.text) {
          textParts.push(b.text);
        } else if (b.type === 'tool_use' && b.name) {
          toolCalls.push({
            id: b.id ?? `toolu_${toolCalls.length}`,
            name: b.name,
            args: b.input ?? {},
          });
        }
      }

      const text = textParts.join('');
      if (!text.trim() && toolCalls.length === 0) {
        throw new ProviderError({
          kind: 'empty_output',
          providerId: this.id,
          message: 'anthropic returned empty content and no tool_use blocks',
          retryable: false,
        });
      }

      const promptTokens = data.usage?.input_tokens;
      const completionTokens = data.usage?.output_tokens;
      return {
        text,
        toolCalls,
        finishReason:
          toolCalls.length > 0
            ? 'tool_calls'
            : data.stop_reason === 'max_tokens'
              ? 'length'
              : 'stop',
        usage:
          promptTokens !== undefined || completionTokens !== undefined
            ? {
                promptTokens,
                completionTokens,
                totalTokens: (promptTokens ?? 0) + (completionTokens ?? 0),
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
        if (!payload) continue;
        try {
          const ev = JSON.parse(payload) as {
            type?: string;
            delta?: { type?: string; text?: string };
          };
          if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
            text += ev.delta.text;
            req.onToken?.(ev.delta.text);
          }
        } catch {
          // Ignore keep-alive/event framing lines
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
