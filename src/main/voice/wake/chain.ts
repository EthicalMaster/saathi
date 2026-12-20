import type { WakeEngine, WakeMode, WakeStatus } from './types';

export class WakeEngineChain {
  private active: WakeEngine | null = null;
  private lastStatus: WakeStatus = {
    activeEngine: 'typed',
    availableEngines: ['typed'],
    micAvailable: false,
  };

  constructor(
    private readonly engines: WakeEngine[],
    private readonly micAvailable: boolean,
  ) {}

  async start(onWake: (phrase?: string) => void): Promise<WakeStatus> {
    const available: WakeMode[] = [];
    const reasons: string[] = [];

    for (const engine of this.engines) {
      const check = await engine.isAvailable();
      if (check.ok) {
        available.push(engine.mode);
      } else if (check.reason) {
        reasons.push(`${engine.mode}: ${check.reason}`);
      }
    }

    for (const engine of this.engines) {
      if (!available.includes(engine.mode)) continue;
      try {
        await engine.start(onWake);
        this.active = engine;
        this.lastStatus = {
          activeEngine: engine.mode,
          availableEngines: available,
          micAvailable: this.micAvailable,
          reason: reasons.length > 0 ? reasons.join('; ') : undefined,
        };
        return this.lastStatus;
      } catch (err) {
        reasons.push(`${engine.mode}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.lastStatus = {
      activeEngine: 'typed',
      availableEngines: ['typed'],
      micAvailable: this.micAvailable,
      reason: reasons.join('; ') || 'Fallback to typed floating bar',
    };
    return this.lastStatus;
  }

  getStatus(): WakeStatus {
    return this.lastStatus;
  }

  async stop(): Promise<void> {
    if (this.active) {
      await this.active.stop();
      this.active = null;
    }
  }
}
