import type { Capability, HealthStatus, ModelInfo, ProviderId } from '../../shared/types';

export type { Capability, HealthStatus, ModelInfo, ProviderId };

export interface ImagePart {
  type: 'image';
  mimeType: string;
  base64: string;
}

export interface TextPart {
  type: 'text';
  text: string;
}

export type ContentPart = TextPart | ImagePart;

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Raw JSON string if parsing failed or needed repair */
  rawArgs?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ContentPart[];
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  temperature?: number;
  maxTokens?: number;
  responseFormat?: 'text' | 'json';
  signal?: AbortSignal;
  onToken?: (delta: string) => void;
}

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface ChatResponse {
  text: string;
  toolCalls: ToolCall[];
  finishReason: 'stop' | 'tool_calls' | 'length' | 'error';
  usage?: TokenUsage;
  model: string;
  providerId: ProviderId;
  raw?: unknown;
}

export interface AudioInput {
  data: Uint8Array;
  mimeType: string;
  filename?: string;
}

export interface TranscribeOptions {
  model?: string;
  language?: string;
  prompt?: string;
  signal?: AbortSignal;
}

export interface Transcript {
  text: string;
  language?: string;
  confidence?: number;
  noSpeechProb?: number;
  avgLogProb?: number;
  compressionRatio?: number;
  providerId: ProviderId;
  model: string;
}

export interface SpeakOptions {
  model?: string;
  voice?: string;
  language?: string;
  signal?: AbortSignal;
}

export interface AudioOutput {
  data: Uint8Array;
  mimeType: string;
  providerId: ProviderId;
  model: string;
}

export interface ListModelsOptions {
  signal?: AbortSignal;
  onPage?: (page: number, accumulatedCount: number) => void;
}

export interface ProviderAdapter {
  id: ProviderId;
  listModels(signal?: AbortSignal, opts?: ListModelsOptions): Promise<ModelInfo[]>;
  chat(req: ChatRequest): Promise<ChatResponse>;
  transcribe?(audio: AudioInput, opts?: TranscribeOptions): Promise<Transcript>;
  speak?(text: string, opts?: SpeakOptions): Promise<AudioOutput>;
  health(signal?: AbortSignal): Promise<HealthStatus>;
}

export function inferCapabilitiesFromModelId(modelId: string, ownedBy?: string): Capability[] {
  const lower = modelId.toLowerCase();
  if (lower.includes('whisper') || lower.includes('distil-whisper')) {
    return ['stt'];
  }
  if (lower.includes('tts') || lower.includes('playai') || lower.includes('orpheus')) {
    return ['tts'];
  }
  if (lower.includes('embed') || lower.includes('bge-') || lower.includes('e5-')) {
    return ['embedding'];
  }
  const isGuard = lower.includes('guard') || lower.includes('safeguard') || lower.includes('moderation');
  const looksVision =
    lower.includes('vision') ||
    lower.includes('-vl') ||
    lower.includes('vl:') ||
    lower.includes('2.5vl') ||
    lower.includes('llava') ||
    lower.includes('llama-4-scout') ||
    lower.includes('llama-4-maverick') ||
    lower.includes('qwen3.8') ||
    lower.includes('qwen2.5vl') ||
    lower.includes('qwen2-vl') ||
    lower.includes('gpt-4o') ||
    lower.includes('gpt-4.1') ||
    lower.includes('gpt-5') ||
    lower.includes('gemini') ||
    lower.includes('pixtral') ||
    lower.includes('gemma-3') ||
    lower.includes('claude-3') ||
    lower.includes('claude-4') ||
    lower.includes('claude-sonnet') ||
    lower.includes('claude-opus') ||
    lower.includes('claude-haiku');

  const looksTextKnown =
    looksVision ||
    isGuard ||
    /\b(llama|qwen|mistral|mixtral|deepseek|gemma|gpt-|o1|o3|o4|claude|command-r|phi-|yi-|solar|compound|allam|kimi|glm|nemotron)\b/i.test(
      lower,
    );

  if (!looksTextKnown) {
    return ['untagged'];
  }

  const caps = new Set<Capability>(['text']);
  if (looksVision) {
    caps.add('vision');
  }
  if (!isGuard) {
    caps.add('tools');
    caps.add('json');
  }
  if (ownedBy?.toLowerCase().includes('google') && lower.includes('live')) {
    caps.add('realtime');
  }
  return [...caps];
}
