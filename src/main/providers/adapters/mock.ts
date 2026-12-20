import type {
  AudioInput,
  AudioOutput,
  ChatRequest,
  ChatResponse,
  HealthStatus,
  ModelInfo,
  ProviderAdapter,
  SpeakOptions,
  TranscribeOptions,
  Transcript,
} from '../types';

export type MockChatHandler = (req: ChatRequest, callIndex: number) => ChatResponse | Promise<ChatResponse>;

export interface MockAdapterOptions {
  chatHandler?: MockChatHandler;
  transcriptText?: string;
  shouldFail?: () => Error | null;
}

export class MockAdapter implements ProviderAdapter {
  readonly id = 'mock' as const;
  private callIndex = 0;
  private options: MockAdapterOptions;

  constructor(options: MockAdapterOptions = {}) {
    this.options = options;
  }

  setChatHandler(handler: MockChatHandler | undefined): void {
    this.options.chatHandler = handler;
    this.callIndex = 0;
  }

  setTranscriptText(text: string): void {
    this.options.transcriptText = text;
  }

  reset(): void {
    this.callIndex = 0;
  }

  async listModels(): Promise<ModelInfo[]> {
    return [
      {
        id: 'mock-vision-tools-v1',
        providerId: 'mock',
        name: 'Mock Vision + Tools',
        capabilities: ['text', 'vision', 'tools', 'json'],
        latencyTier: 'fast',
        priceTier: 'free',
        source: 'discovered',
      },
      {
        id: 'mock-stt-v1',
        providerId: 'mock',
        name: 'Mock STT',
        capabilities: ['stt'],
        latencyTier: 'fast',
        priceTier: 'free',
        source: 'discovered',
      },
      {
        id: 'mock-tts-v1',
        providerId: 'mock',
        name: 'Mock TTS',
        capabilities: ['tts'],
        latencyTier: 'fast',
        priceTier: 'free',
        source: 'discovered',
      },
    ];
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    if (req.signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    const injectedErr = this.options.shouldFail?.();
    if (injectedErr) throw injectedErr;

    const idx = this.callIndex++;
    if (this.options.chatHandler) {
      return this.options.chatHandler(req, idx);
    }

    const firstUser = req.messages.find((m) => m.role === 'user');
    const userText =
      typeof firstUser?.content === 'string'
        ? firstUser.content
        : firstUser?.content
            .filter((p) => p.type === 'text')
            .map((p) => p.text)
            .join(' ') ?? '';

    const lower = userText.toLowerCase();
    const hasTools = Boolean(req.tools && req.tools.length > 0);
    const hasToolOutput = req.messages.some((m) => m.role === 'tool');

    if (hasTools && !hasToolOutput) {
      if (lower.includes('youtube')) {
        return {
          text: 'YouTube khol raha hoon.',
          toolCalls: [
            {
              id: 'mock_tc_1',
              name: 'open_url',
              args: { url: 'https://www.youtube.com/results?search_query=lofi+music' },
            },
          ],
          finishReason: 'tool_calls',
          usage: { promptTokens: 40, completionTokens: 20, totalTokens: 60 },
          model: req.model,
          providerId: 'mock',
        };
      }
      if (lower.includes('notepad')) {
        return {
          text: 'Notepad khol raha hoon.',
          toolCalls: [{ id: 'mock_tc_1', name: 'open_app', args: { name: 'notepad' } }],
          finishReason: 'tool_calls',
          usage: { promptTokens: 40, completionTokens: 15, totalTokens: 55 },
          model: req.model,
          providerId: 'mock',
        };
      }
      if (lower.includes('scroll')) {
        return {
          text: 'Neeche scroll kar raha hoon.',
          toolCalls: [
            { id: 'mock_tc_1', name: 'scroll', args: { direction: 'down', amount: 5 } },
          ],
          finishReason: 'tool_calls',
          usage: { promptTokens: 35, completionTokens: 15, totalTokens: 50 },
          model: req.model,
          providerId: 'mock',
        };
      }
      return {
        text: 'Demo task completed safely.',
        toolCalls: [
          {
            id: 'mock_tc_finish',
            name: 'finish',
            args: {
              summary: `Mock completed: ${userText.slice(0, 80) || 'ready'}`,
              success: true,
            },
          },
        ],
        finishReason: 'tool_calls',
        usage: { promptTokens: 30, completionTokens: 15, totalTokens: 45 },
        model: req.model,
        providerId: 'mock',
      };
    }

    if (hasTools && hasToolOutput) {
      if (lower.includes('notepad') && req.messages.filter((m) => m.role === 'tool').length === 1) {
        const match = userText.match(/(?:likho|write|type)[:\s]+([^\n]+)/i);
        const textToType = match?.[1]?.trim() ?? 'kal meeting 10 baje hai';
        return {
          text: 'Text likh raha hoon.',
          toolCalls: [
            {
              id: 'mock_tc_2',
              name: 'type',
              args: { text: textToType, pressEnter: false },
            },
          ],
          finishReason: 'tool_calls',
          usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70 },
          model: req.model,
          providerId: 'mock',
        };
      }
      return {
        text: 'Kaam ho gaya!',
        toolCalls: [
          {
            id: 'mock_tc_done',
            name: 'finish',
            args: {
              summary: `Done (Mock mode): ${userText.slice(0, 80)}`,
              success: true,
            },
          },
        ],
        finishReason: 'tool_calls',
        usage: { promptTokens: 45, completionTokens: 18, totalTokens: 63 },
        model: req.model,
        providerId: 'mock',
      };
    }

    if (req.onToken) {
      req.onToken('Mock response: ');
      req.onToken(userText.slice(0, 60));
    }

    return {
      text: `Mock response: ${userText.slice(0, 80)}`,
      toolCalls: [],
      finishReason: 'stop',
      usage: { promptTokens: 20, completionTokens: 12, totalTokens: 32 },
      model: req.model,
      providerId: 'mock',
    };
  }

  async transcribe(_audio: AudioInput, opts?: TranscribeOptions): Promise<Transcript> {
    return {
      text: this.options.transcriptText ?? 'Notepad kholo aur likho: hello from mock',
      language: opts?.language ?? 'hi',
      confidence: 0.99,
      providerId: 'mock',
      model: opts?.model ?? 'mock-stt-v1',
    };
  }

  async speak(text: string, opts?: SpeakOptions): Promise<AudioOutput> {
    return {
      data: new TextEncoder().encode(text),
      mimeType: 'audio/mock-text',
      providerId: 'mock',
      model: opts?.model ?? 'mock-tts-v1',
    };
  }

  async health(): Promise<HealthStatus> {
    return {
      ok: true,
      providerId: 'mock',
      latencyMs: 1,
      message: 'Mock provider ready (no API key required)',
      checkedAt: new Date().toISOString(),
    };
  }
}
