import type { WakeEngine } from './types';

export class TypedWakeEngine implements WakeEngine {
  readonly mode = 'typed' as const;
  private callback: ((phrase?: string) => void) | null = null;

  async isAvailable(): Promise<{ ok: boolean; reason?: string }> {
    return { ok: true };
  }

  async start(onWake: (phrase?: string) => void): Promise<void> {
    this.callback = onWake;
  }

  trigger(): void {
    this.callback?.('typed');
  }

  async stop(): Promise<void> {
    this.callback = null;
  }
}
