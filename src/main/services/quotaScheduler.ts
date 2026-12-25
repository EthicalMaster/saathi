import fs from 'node:fs';
import path from 'node:path';
import type { ProviderId } from '../../shared/types';

export type SchedulerPriority = 'interactive' | 'background';
export type ModelTier = 'cheap' | 'planner' | 'vision';

export interface BucketLimits {
  rpm: number;
  tpm: number;
  rpd: number;
}

export interface BucketState {
  limits: BucketLimits;
  remainingRequests: number;
  remainingTokens: number;
  requestsToday: number;
  tokensToday: number;
  minuteResetAt: number;
  dayResetAt: number;
  cooldownUntil: number;
  recent429s: number;
}

export interface QuotaSnapshot {
  updatedAt: string;
  buckets: Array<{
    key: string;
    providerId: string;
    modelId: string;
    limits: BucketLimits;
    remainingRequests: number;
    remainingTokens: number;
    requestsToday: number;
    tokensToday: number;
    recent429s: number;
    cooldownMsRemaining: number;
  }>;
  pausedTasks: number;
  totalTokensToday: number;
}

const DEFAULT_LIMITS_BY_PROVIDER: Record<ProviderId, BucketLimits> = {
  groq: { rpm: 30, tpm: 30000, rpd: 1000 },
  gemini: { rpm: 15, tpm: 250000, rpd: 1000 },
  openrouter: { rpm: 20, tpm: 40000, rpd: 200 },
  'openai-compat': { rpm: 30, tpm: 60000, rpd: 1000 },
  anthropic: { rpm: 50, tpm: 80000, rpd: 5000 },
  deepseek: { rpm: 60, tpm: 120000, rpd: 5000 },
  ollama: { rpm: 120, tpm: 500000, rpd: 100000 },
  mock: { rpm: 600, tpm: 1000000, rpd: 1000000 },
};

export interface LearnedHeaders {
  limitRequests?: number;
  remainingRequests?: number;
  limitTokens?: number;
  remainingTokens?: number;
  retryAfterMs?: number;
}

export class QuotaScheduler {
  private readonly buckets = new Map<string, BucketState>();
  private readonly filePath?: string;
  private readonly now: () => number;
  private pausedTaskCount = 0;
  private proactiveTokensToday = 0;
  private proactiveDayResetAt = 0;

  constructor(options: { dataDir?: string; now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
    if (options.dataDir) {
      this.filePath = path.join(options.dataDir, 'quota.json');
      this.load();
    }
  }

  private bucketKey(providerId: ProviderId, modelId: string): string {
    return `${providerId}:${modelId}`;
  }

  private ensureBucket(providerId: ProviderId, modelId: string): BucketState {
    const key = this.bucketKey(providerId, modelId);
    const now = this.now();
    let b = this.buckets.get(key);
    if (!b) {
      const limits = { ...DEFAULT_LIMITS_BY_PROVIDER[providerId] };
      b = {
        limits,
        remainingRequests: limits.rpm,
        remainingTokens: limits.tpm,
        requestsToday: 0,
        tokensToday: 0,
        minuteResetAt: now + 60_000,
        dayResetAt: now + 86_400_000,
        cooldownUntil: 0,
        recent429s: 0,
      };
      this.buckets.set(key, b);
    }
    if (b.cooldownUntil > 0 && now >= b.cooldownUntil) {
      b.cooldownUntil = 0;
      if (b.remainingRequests === 0) {
        b.remainingRequests = 1;
      }
    }
    if (now >= b.minuteResetAt) {
      b.remainingRequests = b.limits.rpm;
      b.remainingTokens = b.limits.tpm;
      b.minuteResetAt = now + 60_000;
    }
    if (now >= b.dayResetAt) {
      b.requestsToday = 0;
      b.tokensToday = 0;
      b.recent429s = 0;
      b.dayResetAt = now + 86_400_000;
    }
    return b;
  }

  private save(): void {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const data: Record<string, BucketState> = {};
    for (const [k, v] of this.buckets.entries()) {
      data[k] = v;
    }
    const tmp = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, BucketState>;
      for (const [k, v] of Object.entries(raw)) {
        if (v && typeof v === 'object' && v.limits) {
          this.buckets.set(k, v);
        }
      }
    } catch {
      // Corrupt quota file safely ignored
    }
  }

  setLimits(providerId: ProviderId, modelId: string, limits: Partial<BucketLimits>): void {
    const b = this.ensureBucket(providerId, modelId);
    b.limits = { ...b.limits, ...limits };
    b.remainingRequests = Math.min(b.remainingRequests, b.limits.rpm);
    b.remainingTokens = Math.min(b.remainingTokens, b.limits.tpm);
    this.save();
  }

  canAcquire(
    providerId: ProviderId,
    modelId: string,
    estimatedTokens = 500,
    priority: SchedulerPriority = 'interactive',
  ): { ok: boolean; waitMs: number; reason?: string } {
    const b = this.ensureBucket(providerId, modelId);
    const now = this.now();
    if (now < b.cooldownUntil) {
      return { ok: false, waitMs: b.cooldownUntil - now, reason: 'cooldown after 429' };
    }
    if (b.requestsToday >= b.limits.rpd) {
      return { ok: false, waitMs: Math.max(1000, b.dayResetAt - now), reason: 'daily limit reached' };
    }
    const reserve = priority === 'background' ? Math.max(1, Math.floor(b.limits.rpm * 0.2)) : 0;
    if (b.remainingRequests <= reserve) {
      return { ok: false, waitMs: Math.max(100, b.minuteResetAt - now), reason: 'RPM exhausted' };
    }
    if (b.remainingTokens < estimatedTokens) {
      return { ok: false, waitMs: Math.max(100, b.minuteResetAt - now), reason: 'TPM exhausted' };
    }
    return { ok: true, waitMs: 0 };
  }

  consume(providerId: ProviderId, modelId: string, tokensUsed = 500): void {
    const b = this.ensureBucket(providerId, modelId);
    b.remainingRequests = Math.max(0, b.remainingRequests - 1);
    b.remainingTokens = Math.max(0, b.remainingTokens - Math.max(1, tokensUsed));
    b.requestsToday += 1;
    b.tokensToday += Math.max(1, tokensUsed);
    this.save();
  }

  learnFromHeaders(providerId: ProviderId, modelId: string, headers: LearnedHeaders): void {
    const b = this.ensureBucket(providerId, modelId);
    if (headers.limitRequests !== undefined && headers.limitRequests > 0) {
      b.limits.rpm = headers.limitRequests;
    }
    if (headers.remainingRequests !== undefined && headers.remainingRequests >= 0) {
      b.remainingRequests = headers.remainingRequests;
    }
    if (headers.limitTokens !== undefined && headers.limitTokens > 0) {
      b.limits.tpm = headers.limitTokens;
    }
    if (headers.remainingTokens !== undefined && headers.remainingTokens >= 0) {
      b.remainingTokens = headers.remainingTokens;
    }
    this.save();
  }

  record429(providerId: ProviderId, modelId: string, retryAfterMs = 15_000): void {
    const b = this.ensureBucket(providerId, modelId);
    b.recent429s += 1;
    b.remainingRequests = 0;
    b.cooldownUntil = Math.max(b.cooldownUntil, this.now() + Math.max(1000, retryAfterMs));
    this.save();
  }

  /**
   * Pick the candidate with the most remaining headroom that is currently available,
   * or return the shortest wait time when every provider is exhausted.
   */
  pickBestCandidate(
    candidates: Array<{ providerId: ProviderId; modelId: string }>,
    estimatedTokens = 500,
    priority: SchedulerPriority = 'interactive',
  ): {
    chosen?: { providerId: ProviderId; modelId: string };
    waitMs: number;
    allExhausted: boolean;
  } {
    let best: { providerId: ProviderId; modelId: string } | undefined;
    let bestScore = -1;
    let minWait = Number.POSITIVE_INFINITY;

    for (const c of candidates) {
      const check = this.canAcquire(c.providerId, c.modelId, estimatedTokens, priority);
      if (check.ok) {
        const b = this.ensureBucket(c.providerId, c.modelId);
        const rpmRatio = b.remainingRequests / Math.max(1, b.limits.rpm);
        const tpmRatio = b.remainingTokens / Math.max(1, b.limits.tpm);
        const score = Math.min(rpmRatio, tpmRatio);
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      } else {
        minWait = Math.min(minWait, check.waitMs);
      }
    }

    if (best) {
      return { chosen: best, waitMs: 0, allExhausted: false };
    }
    return {
      waitMs: Number.isFinite(minWait) ? minWait : 5000,
      allExhausted: true,
    };
  }

  setPausedTaskCount(count: number): void {
    this.pausedTaskCount = Math.max(0, count);
  }

  private ensureProactiveWindow(): void {
    const now = this.now();
    if (this.proactiveDayResetAt === 0 || now >= this.proactiveDayResetAt) {
      this.proactiveTokensToday = 0;
      this.proactiveDayResetAt = now + 86_400_000;
    }
  }

  canAcquireProactive(estimatedTokens: number, dailyCap: number): { ok: boolean; reason?: string } {
    this.ensureProactiveWindow();
    if (dailyCap <= 0) return { ok: false, reason: 'proactive token cap disabled' };
    if (this.proactiveTokensToday + estimatedTokens > dailyCap) {
      return { ok: false, reason: 'daily proactive token cap reached' };
    }
    return { ok: true };
  }

  consumeProactive(tokensUsed: number): void {
    this.ensureProactiveWindow();
    this.proactiveTokensToday += Math.max(0, tokensUsed);
  }

  getProactiveTokensToday(): number {
    this.ensureProactiveWindow();
    return this.proactiveTokensToday;
  }

  getSnapshot(): QuotaSnapshot {
    const now = this.now();
    let totalTokensToday = 0;
    const list = [...this.buckets.entries()].map(([key, b]) => {
      const [providerId = 'unknown', ...rest] = key.split(':');
      const modelId = rest.join(':');
      totalTokensToday += b.tokensToday;
      return {
        key,
        providerId,
        modelId,
        limits: { ...b.limits },
        remainingRequests: b.remainingRequests,
        remainingTokens: b.remainingTokens,
        requestsToday: b.requestsToday,
        tokensToday: b.tokensToday,
        recent429s: b.recent429s,
        cooldownMsRemaining: Math.max(0, b.cooldownUntil - now),
      };
    });
    return {
      updatedAt: new Date(now).toISOString(),
      buckets: list,
      pausedTasks: this.pausedTaskCount,
      totalTokensToday,
    };
  }
}

export function parseRateLimitHeaders(headers: Headers): LearnedHeaders {
  const num = (k: string) => {
    const v = headers.get(k);
    if (!v) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  return {
    limitRequests: num('x-ratelimit-limit-requests'),
    remainingRequests: num('x-ratelimit-remaining-requests'),
    limitTokens: num('x-ratelimit-limit-tokens'),
    remainingTokens: num('x-ratelimit-remaining-tokens'),
  };
}
