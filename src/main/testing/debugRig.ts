/**
 * Debug-only instrumentation rig (Phase 5 Stage 0.1).
 * ONLY active when SAATHI_DEBUG_RIG=1 is explicitly set in the environment.
 * Never enabled in production.
 */

export interface DebugRigEvent {
  seq: number;
  name: string;
  detail?: Record<string, unknown>;
  timestamp: string;
}

export interface VoiceUsedEvent {
  engine: 'gemini-tts' | 'kokoro' | 'windows-sapi' | 'web-speech' | 'cache' | 'none';
  voice: string;
  lang: 'hi' | 'hinglish' | 'en';
  persona: string;
  rms?: number;
  latencyMs?: number;
  savedWavPath?: string;
  fallbackReason?: string;
  timestamp: string;
}

export function isDebugRigEnabled(): boolean {
  return process.env['SAATHI_DEBUG_RIG'] === '1';
}

export class DebugRigLog {
  private events: DebugRigEvent[] = [];
  private voiceEvents: VoiceUsedEvent[] = [];
  private seq = 0;

  recordEvent(name: string, detail?: Record<string, unknown>): void {
    this.events.push({
      seq: ++this.seq,
      name,
      detail,
      timestamp: new Date().toISOString(),
    });
    if (this.events.length > 300) this.events.shift();
  }

  recordVoiceUsed(entry: Omit<VoiceUsedEvent, 'timestamp'>): void {
    const full: VoiceUsedEvent = { ...entry, timestamp: new Date().toISOString() };
    this.voiceEvents.push(full);
    if (this.voiceEvents.length > 100) this.voiceEvents.shift();
    this.recordEvent('voice:used', {
      engine: full.engine,
      voice: full.voice,
      lang: full.lang,
      persona: full.persona,
      rms: full.rms,
    });
  }

  getEvents(): DebugRigEvent[] {
    return [...this.events];
  }

  getVoiceEvents(): VoiceUsedEvent[] {
    return [...this.voiceEvents];
  }

  clear(): void {
    this.events = [];
    this.voiceEvents = [];
    this.seq = 0;
  }
}
