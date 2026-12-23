import {
  classifyHttpError,
  normalizeThrownError,
  ProviderError,
} from '../errors';
import { MAX_PAGINATION_PAGES } from '../pagination';
import { sanitizeSchemaForGemini } from '../schemaSanitizer';
import {
  inferCapabilitiesFromModelId,
  type AudioInput,
  type AudioOutput,
  type Capability,
  type ChatMessage,
  type ChatRequest,
  type ChatResponse,
  type HealthStatus,
  type ListModelsOptions,
  type ModelInfo,
  type ProviderAdapter,
  type SpeakOptions,
  type ToolCall,
  type TranscribeOptions,
  type Transcript,
} from '../types';

export interface GeminiAdapterOptions {
  getApiKey: () => string | undefined;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  pageSize?: number;
}

interface GeminiModelItem {
  name?: string;
  displayName?: string;
  inputTokenLimit?: number;
  supportedGenerationMethods?: string[];
}

interface GeminiModelsResponse {
  models?: GeminiModelItem[];
  nextPageToken?: string;
}

function inferGeminiCapabilities(cleanId: string, methods: string[]): Capability[] {
  const lowerMethods = methods.map((m) => m.toLowerCase());
  const caps = new Set<Capability>();

  if (lowerMethods.some((m) => m === 'embedcontent' || m === 'embedtext')) {
    caps.add('embedding');
  }
  if (lowerMethods.some((m) => m === 'bidigeneratecontent')) {
    caps.add('realtime');
  }
  if (lowerMethods.some((m) => m === 'generatecontent')) {
    caps.add('text');
    caps.add('tools');
    caps.add('json');
    caps.add('vision');
    if (cleanId.toLowerCase().includes('gemini')) {
      caps.add('stt');
    }
    if (cleanId.toLowerCase().includes('tts')) {
      caps.add('tts');
    }
  }
  if (caps.size > 0) {
    return [...caps];
  }
  return inferCapabilitiesFromModelId(cleanId, 'google');
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        text?: string;
        functionCall?: { name?: string; args?: Record<string, unknown> };
        inlineData?: { mimeType?: string; data?: string };
      }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function pcm16ToWav(pcm: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function toGeminiContents(messages: ChatMessage[]): {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
} {
  const systemParts: string[] = [];
  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      const txt =
        typeof msg.content === 'string'
          ? msg.content
          : msg.content
              .filter((p) => p.type === 'text')
              .map((p) => p.text)
              .join('\n');
      if (txt) systemParts.push(txt);
      continue;
    }

    if (msg.role === 'tool') {
      contents.push({
        role: 'function',
        parts: [
          {
            functionResponse: {
              name: msg.toolName ?? 'tool',
              response: {
                output: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
              },
            },
          },
        ],
      });
      continue;
    }

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const parts: Array<Record<string, unknown>> = [];
      if (typeof msg.content === 'string' && msg.content.trim()) {
        parts.push({ text: msg.content });
      }
      for (const tc of msg.toolCalls) {
        parts.push({
          functionCall: {
            name: tc.name,
            args: tc.args,
          },
        });
      }
      contents.push({ role: 'model', parts });
      continue;
    }

    const parts: Array<Record<string, unknown>> = [];
    if (typeof msg.content === 'string') {
      parts.push({ text: msg.content });
    } else {
      for (const p of msg.content) {
        if (p.type === 'text') {
          parts.push({ text: p.text });
        } else {
          parts.push({
            inlineData: {
              mimeType: p.mimeType,
              data: p.base64,
            },
          });
        }
      }
    }
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts,
    });
  }

  return {
    systemInstruction:
      systemParts.length > 0 ? { parts: [{ text: systemParts.join('\n\n') }] } : undefined,
    contents,
  };
}

export class GeminiAdapter implements ProviderAdapter {
  readonly id = 'gemini' as const;
  private readonly baseUrl: string;
  private readonly getApiKey: () => string | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly pageSize: number;

  constructor(options: GeminiAdapterOptions) {
    this.baseUrl = (options.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta').replace(
      /\/$/,
      '',
    );
    this.getApiKey = options.getApiKey;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.pageSize = Math.max(1, Math.min(options.pageSize ?? 1000, 1000));
  }

  private requireKey(): string {
    const key = this.getApiKey();
    if (!key) {
      throw new ProviderError({
        kind: 'auth',
        providerId: this.id,
        statusCode: 401,
        message: 'Gemini API key is not configured',
        retryable: false,
      });
    }
    return key;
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
    const key = this.requireKey();
    const byId = new Map<string, ModelInfo>();
    const seenTokens = new Set<string>();
    let pageToken: string | undefined;

    for (let page = 1; page <= MAX_PAGINATION_PAGES; page++) {
      const { signal: reqSignal, cleanup } = this.withTimeout(signal);
      try {
        const url = new URL(`${this.baseUrl}/models`);
        url.searchParams.set('pageSize', String(this.pageSize));
        if (pageToken) {
          url.searchParams.set('pageToken', pageToken);
        }
        url.searchParams.set('key', key);

        const res = await this.fetchFn(url.toString(), {
          method: 'GET',
          signal: reqSignal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw classifyHttpError(this.id, res.status, text, res.headers.get('retry-after'));
        }
        const data = (await res.json()) as GeminiModelsResponse;
        for (const m of data.models ?? []) {
          const cleanId = (m.name ?? '').replace(/^models\//, '').trim();
          if (!cleanId) continue;
          const methods = m.supportedGenerationMethods ?? [];
          byId.set(cleanId, {
            id: cleanId,
            providerId: 'gemini' as const,
            name: m.displayName ?? cleanId,
            capabilities: inferGeminiCapabilities(cleanId, methods),
            contextWindow: m.inputTokenLimit,
            source: 'discovered' as const,
          });
        }
        opts?.onPage?.(page, byId.size);

        const nextToken = data.nextPageToken?.trim();
        if (!nextToken || seenTokens.has(nextToken)) {
          break;
        }
        seenTokens.add(nextToken);
        pageToken = nextToken;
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
      const key = this.requireKey();
      const { systemInstruction, contents } = toGeminiContents(req.messages);
      const body: Record<string, unknown> = { contents };
      if (systemInstruction) {
        body['systemInstruction'] = systemInstruction;
      }
      if (req.tools && req.tools.length > 0) {
        body['tools'] = [
          {
            functionDeclarations: req.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: sanitizeSchemaForGemini(t.parameters),
            })),
          },
        ];
      }
      if (req.responseFormat === 'json' || req.maxTokens !== undefined) {
        const genCfg: Record<string, unknown> = {};
        if (req.responseFormat === 'json') genCfg['responseMimeType'] = 'application/json';
        if (req.maxTokens !== undefined) genCfg['maxOutputTokens'] = req.maxTokens;
        body['generationConfig'] = genCfg;
      }

      const modelId = req.model.replace(/^models\//, '');
      const url = `${this.baseUrl}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(key)}`;
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: reqSignal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw classifyHttpError(this.id, res.status, text, res.headers.get('retry-after'));
      }

      const data = (await res.json()) as GeminiGenerateResponse;
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const textParts: string[] = [];
      const toolCalls: ToolCall[] = [];

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part?.text) textParts.push(part.text);
        if (part?.functionCall?.name) {
          toolCalls.push({
            id: `gemini_tc_${i}`,
            name: part.functionCall.name,
            args: part.functionCall.args ?? {},
          });
        }
      }

      const text = textParts.join('');
      if (!text.trim() && toolCalls.length === 0) {
        throw new ProviderError({
          kind: 'empty_output',
          providerId: this.id,
          message: 'Gemini returned empty content and no function calls',
          retryable: false,
        });
      }

      if (req.onToken && text) {
        req.onToken(text);
      }

      return {
        text,
        toolCalls,
        finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
        usage: data.usageMetadata
          ? {
              promptTokens: data.usageMetadata.promptTokenCount,
              completionTokens: data.usageMetadata.candidatesTokenCount,
              totalTokens: data.usageMetadata.totalTokenCount,
            }
          : undefined,
        model: modelId,
        providerId: 'gemini',
        raw: data,
      };
    } catch (err) {
      throw normalizeThrownError(this.id, err);
    } finally {
      cleanup();
    }
  }

  async transcribe(audio: AudioInput, opts?: TranscribeOptions): Promise<Transcript> {
    const model = opts?.model ?? 'gemini-3.1-flash-lite';
    const langHint =
      opts?.language === 'hi'
        ? 'The audio may be in Hindi or Hinglish.'
        : opts?.language === 'hinglish'
          ? 'Transcribe Hinglish in Roman script.'
          : 'Transcribe faithfully in the spoken language (keep Hinglish in Roman script).';

    const res = await this.chat({
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `${langHint} Return only the transcript text.` },
            {
              type: 'image',
              mimeType: audio.mimeType,
              base64: Buffer.from(audio.data).toString('base64'),
            },
          ],
        },
      ],
      signal: opts?.signal,
    });

    return {
      text: res.text.trim(),
      language: opts?.language,
      providerId: 'gemini',
      model,
    };
  }

  async speak(text: string, opts?: SpeakOptions): Promise<AudioOutput> {
    const { signal: reqSignal, cleanup } = this.withTimeout(opts?.signal);
    try {
      const key = this.requireKey();
      const modelId = (opts?.model ?? 'gemini-3.8-flash-lite-tts').replace(/^models\//, '');
      const voiceName = opts?.voice ?? 'Charon';
      const url = `${this.baseUrl}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(key)}`;
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        }),
        signal: reqSignal,
      });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw classifyHttpError(this.id, res.status, bodyText, res.headers.get('retry-after'));
      }
      const data = (await res.json()) as GeminiGenerateResponse;
      const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (!inline?.data) {
        throw new ProviderError({
          kind: 'empty_output',
          providerId: this.id,
          message: 'Gemini TTS returned no audio payload',
          retryable: false,
        });
      }
      const rawBuf = Buffer.from(inline.data, 'base64');
      const mime = (inline.mimeType ?? 'audio/wav').toLowerCase();
      const isAlreadyWav =
        mime.includes('wav') || rawBuf.subarray(0, 4).toString('ascii') === 'RIFF';
      const wav =
        !isAlreadyWav && (mime.includes('l16') || mime.includes('pcm'))
          ? pcm16ToWav(rawBuf, 24000, 1)
          : rawBuf;
      return {
        data: wav,
        mimeType: isAlreadyWav || mime.includes('l16') || mime.includes('pcm') ? 'audio/wav' : mime,
        providerId: 'gemini',
        model: modelId,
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
        providerId: 'gemini',
        latencyMs: Date.now() - start,
        message: 'Connected',
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      const normalized = normalizeThrownError(this.id, err);
      return {
        ok: false,
        providerId: 'gemini',
        latencyMs: Date.now() - start,
        message: normalized.message,
        needsAuth: normalized.kind === 'auth',
        checkedAt: new Date().toISOString(),
      };
    }
  }
}
