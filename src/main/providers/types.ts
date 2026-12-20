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

export interface ProviderAdapter {
  id: ProviderId;
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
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
  if (lower.includes('tts') || lower.includes('playai')) {
    return ['tts'];
  }
  if (lower.includes('embed')) {
    return ['embedding'];
  }
  const caps = new Set<Capability>(['text']);
  const looksVision =
    lower.includes('vision') ||
    lower.includes('vl') ||
    lower.includes('llava') ||
    lower.includes('llama-4-scout') ||
    lower.includes('llama-4-maverick') ||
    lower.includes('qwen3.8') ||
    lower.includes('qwen2.5vl') ||
    lower.includes('qwen2-vl') ||
    lower.includes('gpt-4o') ||
    lower.includes('gemini') ||
    lower.includes('pixtral') ||
    lower.includes('gemma-3');

  if (looksVision) {
    caps.add('vision');
  }
  const isGuard = lower.includes('guard') || lower.includes('safeguard');
  if (!isGuard) {
    caps.add('tools');
    caps.add('json');
  }
  if (ownedBy?.toLowerCase().includes('google') && lower.includes('live')) {
    caps.add('realtime');
  }
  return [...caps];
}
