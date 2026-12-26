import { isLiveInterruptPhrase } from './audioUtils';
import { buildLiveSystemInstruction, GEMINI_LIVE_MODEL } from './systemPrompt';
import {
  LIVE_TOOL_DECLARATIONS,
  type LiveToolExecutor,
  type LiveToolResult,
} from './tools';

export interface LiveLatencyMetrics {
  turnId: number;
  endOfSpeechAt?: number;
  firstToolCallAt?: number;
  firstToolDoneAt?: number;
  firstAudioOutAt?: number;
  endToFirstToolMs?: number;
  endToFirstToolDoneMs?: number;
  endToFirstAudioMs?: number;
  toolsCalled: string[];
  model: string;
}

export type LiveSessionState =
  | 'idle'
  | 'connecting'
  | 'ready'
  | 'reconnecting'
  | 'fallback'
  | 'closed';

export interface LiveWebSocketLike {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send: (data: string) => void;
  close: () => void;
}

export interface GeminiLiveSessionEvents {
  onStateChange?: (state: LiveSessionState, detail?: string) => void;
  onInputTranscript?: (text: string, isFinal: boolean) => void;
  onOutputTranscript?: (text: string, isFinal: boolean) => void;
  onAudioOut?: (base64Pcm24k: string) => void;
  onInterrupted?: (reason: string) => void;
  onToolActivity?: (phase: 'start' | 'done', name: string, result?: LiveToolResult) => void;
  onTurnComplete?: (metrics: LiveLatencyMetrics) => void;
  onFallbackNeeded?: (reason: string) => void;
}

export interface GeminiLiveSessionOptions {
  getApiKey: () => string | undefined;
  toolExecutor: LiveToolExecutor;
  model?: string;
  voiceName?: string;
  events?: GeminiLiveSessionEvents;
  createWebSocket?: (url: string) => LiveWebSocketLike;
  reconnectBaseMs?: number;
  maxReconnectAttempts?: number;
}

const WS_OPEN = 1;
const BASE_WS_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const GEMINI_LIVE_VOICES = new Set([
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Aoede',
  'Leda',
  'Orus',
  'Zephyr',
  'Callirrhoe',
  'Autonoe',
  'Enceladus',
  'Iapetus',
  'Umbriel',
  'Algieba',
  'Despina',
  'Erinome',
  'Algenib',
  'Rasalgethi',
  'Laomedeia',
  'Achernar',
  'Alnilam',
  'Schedar',
  'Gacrux',
  'Pulcherrima',
  'Achird',
  'Zubenelgenubi',
  'Vindemiatrix',
  'Sadachbia',
  'Sadaltager',
  'Sulafat',
]);

export function resolveGeminiLiveVoiceName(hint?: string): string {
  const trimmed = hint?.trim();
  if (trimmed && GEMINI_LIVE_VOICES.has(trimmed)) return trimmed;
  return 'Puck';
}

export class GeminiLiveSession {
  private ws: LiveWebSocketLike | null = null;
  private state: LiveSessionState = 'idle';
  private resumeHandle: string | undefined;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manualClose = false;
  private connectPromise: Promise<boolean> | null = null;
  private resolveSetup: ((ok: boolean) => void) | null = null;
  private setupTimer: ReturnType<typeof setTimeout> | null = null;
  private activeToolAborts = new Map<string, AbortController>();
  private toolQueue: Promise<void> = Promise.resolve();
  private queuedFrames: string[] = [];
  private turnSeq = 0;
  private currentTurn: LiveLatencyMetrics;
  private recentMetrics: LiveLatencyMetrics[] = [];
  private inputTurnBuffer = '';
  private outputTurnBuffer = '';
  private readonly model: string;
  private readonly voiceName: string;
  private readonly reconnectBaseMs: number;
  private readonly maxReconnectAttempts: number;

  constructor(private readonly opts: GeminiLiveSessionOptions) {
    this.model = opts.model ?? GEMINI_LIVE_MODEL;
    this.voiceName = resolveGeminiLiveVoiceName(opts.voiceName);
    this.reconnectBaseMs = opts.reconnectBaseMs ?? 800;
    this.maxReconnectAttempts = opts.maxReconnectAttempts ?? 5;
    this.currentTurn = { turnId: 0, toolsCalled: [], model: this.model };
  }

  getState(): LiveSessionState {
    return this.state;
  }

  getResumeHandle(): string | undefined {
    return this.resumeHandle;
  }

  getRecentMetrics(): LiveLatencyMetrics[] {
    return [...this.recentMetrics];
  }

  hasApiKey(): boolean {
    return Boolean(this.opts.getApiKey()?.trim());
  }

  private setState(next: LiveSessionState, detail?: string): void {
    this.state = next;
    this.opts.events?.onStateChange?.(next, detail);
  }

  buildSetupPayload(): Record<string, unknown> {
    const setup: Record<string, unknown> = {
      model: this.model,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: this.voiceName,
            },
          },
        },
      },
      systemInstruction: {
        parts: [{ text: buildLiveSystemInstruction() }],
      },
      tools: [
        {
          functionDeclarations: LIVE_TOOL_DECLARATIONS,
        },
      ],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
    };
    return { setup };
  }

  async connect(): Promise<boolean> {
    if (this.state === 'ready' && this.ws && this.ws.readyState === WS_OPEN) {
      return true;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }
    const key = this.opts.getApiKey()?.trim();
    if (!key) {
      this.setState('fallback', 'No Gemini API key configured');
      this.opts.events?.onFallbackNeeded?.('No Gemini API key configured');
      return false;
    }

    this.manualClose = false;
    this.setState(this.resumeHandle ? 'reconnecting' : 'connecting');

    this.connectPromise = new Promise<boolean>((resolve) => {
      this.resolveSetup = resolve;
      const url = `${BASE_WS_ENDPOINT}?key=${encodeURIComponent(key)}`;
      const wsFactory =
        this.opts.createWebSocket ?? ((u: string) => new WebSocket(u) as unknown as LiveWebSocketLike);
      let ws: LiveWebSocketLike;
      try {
        ws = wsFactory(url);
      } catch (err) {
        this.finishSetup(false, err instanceof Error ? err.message : 'WebSocket creation failed');
        return;
      }
      this.ws = ws;
      this.setupTimer = setTimeout(() => {
        this.finishSetup(false, 'Gemini Live setup timeout');
        try {
          ws.close();
        } catch {
          // ignore
        }
      }, 9000);

      ws.onopen = () => {
        try {
          ws.send(JSON.stringify(this.buildSetupPayload()));
        } catch (err) {
          this.finishSetup(false, err instanceof Error ? err.message : 'Failed to send setup frame');
        }
      };

      ws.onmessage = (ev) => {
        void this.handleRawMessage(ev.data);
      };

      ws.onerror = () => {
        if (this.state === 'connecting' || this.state === 'reconnecting') {
          this.finishSetup(false, 'Gemini Live WebSocket error');
        }
      };

      ws.onclose = (ev) => {
        const wasReady = this.state === 'ready';
        if (this.setupTimer) {
          clearTimeout(this.setupTimer);
          this.setupTimer = null;
        }
        if (this.ws === ws) this.ws = null;
        if (this.resolveSetup) {
          const reason = ev?.reason || `Closed (${ev?.code ?? 'unknown'})`;
          const staleHandle =
            Boolean(this.resumeHandle) &&
            /session not found|expired|invalid.*handle/i.test(reason);
          if (staleHandle) {
            this.resumeHandle = undefined;
            this.ws = null;
            this.setState('reconnecting', 'Session expired — starting fresh session');
            const retryWs = wsFactory(url);
            this.ws = retryWs;
            retryWs.onopen = () => {
              try {
                retryWs.send(JSON.stringify(this.buildSetupPayload()));
              } catch (err) {
                this.finishSetup(false, err instanceof Error ? err.message : 'Retry send failed');
              }
            };
            retryWs.onmessage = (e) => {
              void this.handleRawMessage(e.data);
            };
            retryWs.onerror = () => {
              if (this.state === 'connecting' || this.state === 'reconnecting') {
                this.finishSetup(false, 'Gemini Live retry WebSocket error');
              }
            };
            retryWs.onclose = (closeEv) => {
              if (this.ws === retryWs) this.ws = null;
              if (this.resolveSetup) {
                this.finishSetup(false, closeEv?.reason || `Closed (${closeEv?.code ?? 'unknown'})`);
              }
              if (!this.manualClose && this.state === 'ready') {
                this.scheduleReconnect(closeEv?.reason || 'Connection dropped');
              }
            };
            return;
          }
          this.finishSetup(false, reason);
        }
        if (this.manualClose) {
          this.setState('closed');
          return;
        }
        if (wasReady) {
          this.scheduleReconnect(ev?.reason || 'Connection dropped');
        }
      };
    });

    const ok = await this.connectPromise;
    this.connectPromise = null;
    return ok;
  }

  private finishSetup(ok: boolean, reason?: string): void {
    if (this.setupTimer) {
      clearTimeout(this.setupTimer);
      this.setupTimer = null;
    }
    const done = this.resolveSetup;
    this.resolveSetup = null;
    if (ok) {
      this.reconnectAttempts = 0;
      this.setState('ready');
      this.flushQueue();
      done?.(true);
    } else {
      this.setState('fallback', reason);
      this.opts.events?.onFallbackNeeded?.(reason ?? 'Gemini Live unavailable');
      done?.(false);
    }
  }

  private scheduleReconnect(reason: string): void {
    if (this.manualClose || this.reconnectTimer) return;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.setState('fallback', `Max reconnect attempts exceeded (${reason})`);
      this.opts.events?.onFallbackNeeded?.(reason);
      return;
    }
    this.reconnectAttempts += 1;
    const delay = Math.min(8000, this.reconnectBaseMs * Math.pow(1.6, this.reconnectAttempts - 1));
    this.setState('reconnecting', `${reason} — resuming in ${Math.round(delay)}ms`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualClose) {
        void this.connect();
      }
    }, delay);
  }

  private sendFrame(payload: Record<string, unknown>): void {
    const raw = JSON.stringify(payload);
    if (this.state === 'ready' && this.ws && this.ws.readyState === WS_OPEN) {
      this.ws.send(raw);
    } else {
      if (this.queuedFrames.length < 40) {
        this.queuedFrames.push(raw);
      }
    }
  }

  private flushQueue(): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return;
    while (this.queuedFrames.length > 0) {
      const next = this.queuedFrames.shift();
      if (next) this.ws.send(next);
    }
  }

  markEndOfSpeech(timestampMs = Date.now()): void {
    this.turnSeq += 1;
    this.inputTurnBuffer = '';
    this.outputTurnBuffer = '';
    this.currentTurn = {
      turnId: this.turnSeq,
      endOfSpeechAt: timestampMs,
      toolsCalled: [],
      model: this.model,
    };
  }

  sendAudioChunk(base64Pcm16k: string): void {
    if (!base64Pcm16k) return;
    this.sendFrame({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: base64Pcm16k,
        },
      },
    });
  }

  sendAudioStreamEnd(): void {
    this.markEndOfSpeech(Date.now());
    this.sendFrame({
      realtimeInput: {
        audioStreamEnd: true,
      },
    });
  }

  sendImageFrame(base64: string, mimeType: 'image/png' | 'image/jpeg'): void {
    this.sendFrame({
      realtimeInput: {
        video: {
          mimeType,
          data: base64,
        },
      },
    });
  }

  sendText(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (isLiveInterruptPhrase(trimmed)) {
      this.interrupt('stop-phrase');
      return;
    }
    this.markEndOfSpeech(Date.now());
    this.opts.toolExecutor.setLastUserText(trimmed);
    this.opts.events?.onInputTranscript?.(trimmed, true);
    this.sendFrame({
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: trimmed }] }],
        turnComplete: true,
      },
    });
  }

  interrupt(reason = 'user-interrupt'): void {
    for (const controller of this.activeToolAborts.values()) {
      controller.abort();
    }
    this.activeToolAborts.clear();
    this.queuedFrames.length = 0;
    this.opts.events?.onInterrupted?.(reason);
  }

  close(): void {
    this.manualClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.setupTimer) {
      clearTimeout(this.setupTimer);
      this.setupTimer = null;
    }
    for (const controller of this.activeToolAborts.values()) {
      controller.abort();
    }
    this.activeToolAborts.clear();
    this.queuedFrames.length = 0;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setState('closed');
  }

  private async decodeRawData(data: unknown): Promise<string> {
    if (typeof data === 'string') return data;
    if (data && typeof (data as { arrayBuffer?: unknown }).arrayBuffer === 'function') {
      const buf = await (data as Blob).arrayBuffer();
      return Buffer.from(buf).toString('utf8');
    }
    if (Buffer.isBuffer(data)) return data.toString('utf8');
    if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
    return '';
  }

  private async handleRawMessage(rawData: unknown): Promise<void> {
    const text = await this.decodeRawData(rawData);
    if (!text) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg['setupComplete'] !== undefined) {
      this.finishSetup(true);
      return;
    }

    const voiceActivity = msg['voiceActivity'] as { type?: string } | undefined;
    if (voiceActivity?.type === 'ACTIVITY_END' && !this.currentTurn.endOfSpeechAt) {
      this.currentTurn.endOfSpeechAt = Date.now();
    }

    const resumption = msg['sessionResumptionUpdate'] as { newHandle?: string } | undefined;
    if (resumption?.newHandle) {
      this.resumeHandle = resumption.newHandle;
    }

    if (msg['goAway']) {
      if (this.ws) {
        try {
          this.ws.close();
        } catch {
          // ignore
        }
      }
      this.scheduleReconnect('Server GoAway');
      return;
    }

    const cancellation = msg['toolCallCancellation'] as { ids?: string[] } | undefined;
    if (Array.isArray(cancellation?.ids)) {
      for (const id of cancellation.ids) {
        const ctrl = this.activeToolAborts.get(id);
        if (ctrl) {
          ctrl.abort();
          this.activeToolAborts.delete(id);
        }
      }
    }

    const toolCall = msg['toolCall'] as
      | { functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> }
      | undefined;
    if (Array.isArray(toolCall?.functionCalls) && toolCall.functionCalls.length > 0) {
      const calls = toolCall.functionCalls;
      // Serialize browser/desktop tool calls so concurrent toolCall frames never race focus or input values.
      this.toolQueue = this.toolQueue
        .then(() => this.handleToolCalls(calls))
        .catch(() => undefined);
    }

    const serverContent = msg['serverContent'] as
      | {
          interrupted?: boolean;
          turnComplete?: boolean;
          inputTranscription?: { text?: string };
          outputTranscription?: { text?: string };
          modelTurn?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
              text?: string;
            }>;
          };
        }
      | undefined;

    if (!serverContent) return;

    if (serverContent.interrupted) {
      this.interrupt('server-interrupted');
    }

    const inText = serverContent.inputTranscription?.text;
    if (inText) {
      this.inputTurnBuffer += inText;
      this.opts.toolExecutor.setLastUserText(this.inputTurnBuffer);
      this.opts.events?.onInputTranscript?.(this.inputTurnBuffer.trim(), false);
      if (isLiveInterruptPhrase(this.inputTurnBuffer) || isLiveInterruptPhrase(inText)) {
        this.interrupt('stop-phrase');
      }
    }

    const outText = serverContent.outputTranscription?.text;
    if (outText) {
      this.outputTurnBuffer += outText;
      this.opts.events?.onOutputTranscript?.(this.outputTurnBuffer.trim(), false);
    }

    const parts = serverContent.modelTurn?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/pcm')) {
        if (!this.currentTurn.firstAudioOutAt) {
          const now = Date.now();
          this.currentTurn.firstAudioOutAt = now;
          if (this.currentTurn.endOfSpeechAt) {
            this.currentTurn.endToFirstAudioMs = now - this.currentTurn.endOfSpeechAt;
          }
        }
        this.opts.events?.onAudioOut?.(part.inlineData.data);
      }
    }

    if (serverContent.turnComplete) {
      if (this.inputTurnBuffer.trim()) {
        this.opts.events?.onInputTranscript?.(this.inputTurnBuffer.trim(), true);
      }
      if (this.outputTurnBuffer.trim()) {
        this.opts.events?.onOutputTranscript?.(this.outputTurnBuffer.trim(), true);
      }
      const completed = { ...this.currentTurn, toolsCalled: [...this.currentTurn.toolsCalled] };
      this.recentMetrics.unshift(completed);
      if (this.recentMetrics.length > 30) this.recentMetrics.length = 30;
      this.opts.events?.onTurnComplete?.(completed);
      this.inputTurnBuffer = '';
      this.outputTurnBuffer = '';
      this.currentTurn = { turnId: this.turnSeq, toolsCalled: [], model: this.model };
    }
  }

  private async handleToolCalls(
    calls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>,
  ): Promise<void> {
    const now = Date.now();
    if (!this.currentTurn.firstToolCallAt) {
      this.currentTurn.firstToolCallAt = now;
      if (this.currentTurn.endOfSpeechAt) {
        this.currentTurn.endToFirstToolMs = now - this.currentTurn.endOfSpeechAt;
      }
    }

    const responses: Array<{
      id?: string;
      name: string;
      response: { result: Record<string, unknown> };
    }> = [];
    const imagesToSend: Array<{ base64: string; mimeType: 'image/png' | 'image/jpeg' }> = [];

    for (const call of calls) {
      const name = call.name ?? '';
      if (!name) continue;
      const callId = call.id ?? `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const controller = new AbortController();
      this.activeToolAborts.set(callId, controller);
      this.currentTurn.toolsCalled.push(name);
      this.opts.events?.onToolActivity?.('start', name);

      const args = call.args ?? {};
      const res = await this.opts.toolExecutor.execute(name, args, controller.signal);
      this.activeToolAborts.delete(callId);

      if (!this.currentTurn.firstToolDoneAt) {
        const doneAt = Date.now();
        this.currentTurn.firstToolDoneAt = doneAt;
        if (this.currentTurn.endOfSpeechAt) {
          this.currentTurn.endToFirstToolDoneMs = doneAt - this.currentTurn.endOfSpeechAt;
        }
      }
      this.opts.events?.onToolActivity?.('done', name, res);

      if (res.inlineImage) {
        imagesToSend.push(res.inlineImage);
      }

      responses.push({
        ...(call.id ? { id: call.id } : {}),
        name,
        response: {
          result: {
            ok: res.ok,
            message: res.message,
            ...(res.blocked ? { blocked: true } : {}),
            ...(res.needsConfirmation ? { needsConfirmation: true } : {}),
            ...(res.data ?? {}),
          },
        },
      });
    }

    if (responses.length > 0 && this.ws && this.ws.readyState === WS_OPEN) {
      this.ws.send(
        JSON.stringify({
          toolResponse: {
            functionResponses: responses,
          },
        }),
      );
      for (const img of imagesToSend) {
        this.sendImageFrame(img.base64, img.mimeType);
      }
    }
  }
}
