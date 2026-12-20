import type { WakeEngine } from './types';

export class PttWakeEngine implements WakeEngine {
  readonly mode = 'ptt' as const;
  private callback: ((phrase?: string) => void) | null = null;

  constructor(private readonly micAvailable = true) {}

  async isAvailable(): Promise<{ ok: boolean; reason?: string }> {
    if (!this.micAvailable) {
      return { ok: false, reason: 'Microphone permission missing or unavailable' };
    }
    return { ok: true };
  }

  async start(onWake: (phrase?: string) => void): Promise<void> {
    this.callback = onWake;
  }

  trigger(): void {
    this.callback?.('ptt');
  }

  async stop(): Promise<void> {
    this.callback = null;
  }
}
