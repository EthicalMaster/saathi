import fs from 'node:fs';
import path from 'node:path';
import type { ProviderId } from '../../shared/types';

export interface ModelPriceEntry {
  inputUsdPer1M: number;
  outputUsdPer1M: number;
}

export interface SpendLedger {
  dayKey: string;
  monthKey: string;
  dailyUsd: Record<string, number>;
  monthlyUsd: Record<string, number>;
}

export interface SpendCapSettings {
  currency?: 'USD' | 'INR';
  dailyCapUsd: Record<string, number>;
  monthlyCapUsd: Record<string, number>;
  priceTable: Record<string, ModelPriceEntry>;
}

export class CostCapError extends Error {
  readonly providerId: string;
  readonly capType: 'daily' | 'monthly';
  readonly spentUsd: number;
  readonly capUsd: number;

  constructor(providerId: string, capType: 'daily' | 'monthly', spentUsd: number, capUsd: number) {
    super(
      `${providerId} ${capType} spend cap reached ($${spentUsd.toFixed(4)} / $${capUsd.toFixed(2)}).`,
    );
    this.name = 'CostCapError';
    this.providerId = providerId;
    this.capType = capType;
    this.spentUsd = spentUsd;
    this.capUsd = capUsd;
  }
}

function dayKeyOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function monthKeyOf(now: Date): string {
  return now.toISOString().slice(0, 7);
}

/**
 * Cost guard for paid providers (Phase 4 Stage 1.4).
 * Uses user-editable price tables (never treats hardcoded prices as ground truth)
 * and enforces strict daily & monthly spend caps before every paid call.
 */
export class CostGuard {
  private ledger: SpendLedger;
  private readonly filePath?: string;
  private readonly now: () => Date;

  constructor(options: { dataDir?: string; now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
    const d = this.now();
    this.ledger = {
      dayKey: dayKeyOf(d),
      monthKey: monthKeyOf(d),
      dailyUsd: {},
      monthlyUsd: {},
    };
    if (options.dataDir) {
      this.filePath = path.join(options.dataDir, 'spend.json');
      this.load();
    }
  }

  private rollover(): void {
    const d = this.now();
    const dk = dayKeyOf(d);
    const mk = monthKeyOf(d);
    if (this.ledger.dayKey !== dk) {
      this.ledger.dayKey = dk;
      this.ledger.dailyUsd = {};
    }
    if (this.ledger.monthKey !== mk) {
      this.ledger.monthKey = mk;
      this.ledger.monthlyUsd = {};
    }
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as SpendLedger;
      if (parsed && parsed.dailyUsd && parsed.monthlyUsd) {
        this.ledger = parsed;
      }
      this.rollover();
    } catch {
      // Ignore corrupt spend ledger cleanly
    }
  }

  private save(): void {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(this.ledger, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  estimateCost(
    providerId: string,
    modelId: string,
    promptTokens: number,
    completionTokens: number,
    priceTable: Record<string, ModelPriceEntry>,
  ): number {
    const entry =
      priceTable[`${providerId}:${modelId}`] ??
      priceTable[modelId] ??
      priceTable[providerId];
    if (!entry) return 0;
    return (
      (Math.max(0, promptTokens) / 1_000_000) * entry.inputUsdPer1M +
      (Math.max(0, completionTokens) / 1_000_000) * entry.outputUsdPer1M
    );
  }

  checkCanSpend(
    providerId: ProviderId,
    estimatedUsd: number,
    caps: SpendCapSettings,
  ): { ok: boolean; error?: CostCapError } {
    this.rollover();
    const dailyCap = caps.dailyCapUsd[providerId];
    const monthlyCap = caps.monthlyCapUsd[providerId];
    const spentDay = this.ledger.dailyUsd[providerId] ?? 0;
    const spentMonth = this.ledger.monthlyUsd[providerId] ?? 0;

    if (dailyCap !== undefined && dailyCap > 0 && spentDay + estimatedUsd > dailyCap) {
      return { ok: false, error: new CostCapError(providerId, 'daily', spentDay, dailyCap) };
    }
    if (monthlyCap !== undefined && monthlyCap > 0 && spentMonth + estimatedUsd > monthlyCap) {
      return { ok: false, error: new CostCapError(providerId, 'monthly', spentMonth, monthlyCap) };
    }
    return { ok: true };
  }

  recordSpend(
    providerId: ProviderId,
    modelId: string,
    promptTokens: number,
    completionTokens: number,
    priceTable: Record<string, ModelPriceEntry>,
  ): number {
    this.rollover();
    const cost = this.estimateCost(providerId, modelId, promptTokens, completionTokens, priceTable);
    this.ledger.dailyUsd[providerId] = (this.ledger.dailyUsd[providerId] ?? 0) + cost;
    this.ledger.monthlyUsd[providerId] = (this.ledger.monthlyUsd[providerId] ?? 0) + cost;
    this.save();
    return cost;
  }

  getSnapshot(): SpendLedger {
    this.rollover();
    return {
      dayKey: this.ledger.dayKey,
      monthKey: this.ledger.monthKey,
      dailyUsd: { ...this.ledger.dailyUsd },
      monthlyUsd: { ...this.ledger.monthlyUsd },
    };
  }
}
