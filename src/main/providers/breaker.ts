export type CircuitState = 'closed' | 'open' | 'half-open';

interface BreakerRecord {
  failures: number;
  state: CircuitState;
  openedAt: number;
  halfOpenInFlight: boolean;
}

export class CircuitBreaker {
  private readonly records = new Map<string, BreakerRecord>();

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 60000,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private key(providerId: string, modelId: string): string {
    return `${providerId}:${modelId}`;
  }

  getState(providerId: string, modelId: string): CircuitState {
    const rec = this.records.get(this.key(providerId, modelId));
    if (!rec) return 'closed';
    if (rec.state === 'open' && this.now() - rec.openedAt >= this.cooldownMs) {
      rec.state = 'half-open';
      rec.halfOpenInFlight = false;
    }
    return rec.state;
  }

  canExecute(providerId: string, modelId: string): boolean {
    const state = this.getState(providerId, modelId);
    if (state === 'closed') return true;
    if (state === 'open') return false;
    const rec = this.records.get(this.key(providerId, modelId));
    if (!rec) return true;
    if (rec.halfOpenInFlight) return false;
    rec.halfOpenInFlight = true;
    return true;
  }

  recordSuccess(providerId: string, modelId: string): void {
    this.records.delete(this.key(providerId, modelId));
  }

  recordFailure(providerId: string, modelId: string): CircuitState {
    const k = this.key(providerId, modelId);
    const existing = this.records.get(k);
    const failures = (existing?.failures ?? 0) + 1;
    const shouldOpen = existing?.state === 'half-open' || failures >= this.failureThreshold;
    const rec: BreakerRecord = {
      failures,
      state: shouldOpen ? 'open' : 'closed',
      openedAt: shouldOpen ? this.now() : 0,
      halfOpenInFlight: false,
    };
    this.records.set(k, rec);
    return rec.state;
  }

  reset(): void {
    this.records.clear();
  }
}
