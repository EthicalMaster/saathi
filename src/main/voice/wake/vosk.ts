import fs from 'node:fs';
import type { WakeEngine } from './types';

export class VoskWakeEngine implements WakeEngine {
  readonly mode = 'vosk' as const;
  private running = false;

  constructor(private readonly modelDir?: string) {}

  async isAvailable(): Promise<{ ok: boolean; reason?: string }> {
    if (!this.modelDir || !fs.existsSync(this.modelDir)) {
      return { ok: false, reason: 'Vosk offline wake model not installed' };
    }
    try {
      // Optional dependency: loaded dynamically only if user installed it
      const modName = 'vosk';
      await import(/* @vite-ignore */ modName);
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Optional "vosk" package not installed' };
    }
  }

  async start(_onWake: (phrase?: string) => void): Promise<void> {
    const check = await this.isAvailable();
    if (!check.ok) {
      throw new Error(check.reason ?? 'Vosk unavailable');
    }
    this.running = true;
  }

  async stop(): Promise<void> {
    this.running = false;
  }

  isRunning(): boolean {
    return this.running;
  }
}
