/**
 * Phase 4 Stage 3: Latency tracker, budgets, p50/p95 stats, and instant acks.
 */
export type LatencyStage = 'stt' | 'understand' | 'plan' | 'tool' | 'verify' | 'total';

export const LATENCY_BUDGETS_MS = {
  ackMs: 500,
  fastFirstActionMs: 3000,
  plannedFirstActionMs: 6000,
} as const;

const INSTANT_ACKS: Record<'en' | 'hi' | 'hinglish', string[]> = {
  en: ['Got it.', 'One second.', 'On it.'],
  hi: ['ठीक है।', 'एक सेकंड।', 'कर रहा हूँ।'],
  hinglish: ['Theek hai.', 'Ek second.', 'Kar raha hoon.'],
};

let ackIndex = 0;
export function pickInstantAck(language: 'en' | 'hi' | 'hinglish' | 'mixed' = 'hinglish'): string {
  const key = language === 'mixed' ? 'hinglish' : language;
  const list = INSTANT_ACKS[key] ?? INSTANT_ACKS.hinglish;
  return list[ackIndex++ % list.length]!;
}

export function percentile(samples: number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

export class LatencyTracker {
  private readonly samples: Record<LatencyStage, number[]> = {
    stt: [],
    understand: [],
    plan: [],
    tool: [],
    verify: [],
    total: [],
  };

  record(stage: LatencyStage, durationMs: number): void {
    const arr = this.samples[stage];
    arr.push(Math.max(0, Math.round(durationMs)));
    if (arr.length > 200) arr.shift();
  }

  stats(stage: LatencyStage): { count: number; p50: number; p95: number } {
    const arr = this.samples[stage];
    return { count: arr.length, p50: percentile(arr, 50), p95: percentile(arr, 95) };
  }

  getAllStats(): Record<LatencyStage, { count: number; p50: number; p95: number }> {
    return {
      stt: this.stats('stt'),
      understand: this.stats('understand'),
      plan: this.stats('plan'),
      tool: this.stats('tool'),
      verify: this.stats('verify'),
      total: this.stats('total'),
    };
  }
}

/**
 * Race two interactive provider promises when spare quota allows (hedged request).
 * Off by default for paid providers.
 */
export async function raceHedged<T>(
  primary: () => Promise<T>,
  secondary: () => Promise<T>,
  enabled: boolean,
): Promise<T> {
  if (!enabled) return primary();
  return Promise.any([primary(), secondary()]);
}
