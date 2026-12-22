import type { DesktopDriver, ScreenshotResult } from '../desktop/driver';
import { computeScreenHash } from '../desktop/screenshot';

export type PerceptionLevel = 0 | 1 | 2 | 3;

export interface PerceptionObservation {
  level: PerceptionLevel;
  noChange: boolean;
  tokensUsed: number;
  summary: string;
  activeWindowTitle?: string;
  openWindows?: string[];
  uiElements?: Array<{ label: string; x: number; y: number; isPassword?: boolean }>;
  domText?: string;
  ocrText?: string;
  screenshot?: ScreenshotResult;
  cached: boolean;
}

export interface PerceptionTokensByLevel {
  level0: number;
  level1: number;
  level2: number;
  level3: number;
}

export interface LocalOcrRunner {
  ocr(region?: { x: number; y: number; width: number; height: number }): Promise<string>;
}

export function estimateImageTokens(width: number, height: number): number {
  const tilesX = Math.max(1, Math.ceil(width / 512));
  const tilesY = Math.max(1, Math.ceil(height / 512));
  return 85 + tilesX * tilesY * 170;
}

export class PerceptionService {
  private lastHash: string | null = null;
  private cachedObs: { key: string; at: number; value: PerceptionObservation } | null = null;
  private readonly tokensByLevel: PerceptionTokensByLevel = {
    level0: 0,
    level1: 0,
    level2: 0,
    level3: 0,
  };

  constructor(
    private readonly options: {
      cacheTtlMs?: number;
      now?: () => number;
      ocrRunner?: LocalOcrRunner;
    } = {},
  ) {}

  private get now(): () => number {
    return this.options.now ?? (() => Date.now());
  }

  private get cacheTtlMs(): number {
    return this.options.cacheTtlMs ?? 1500;
  }

  resetTaskBudget(): void {
    this.tokensByLevel.level0 = 0;
    this.tokensByLevel.level1 = 0;
    this.tokensByLevel.level2 = 0;
    this.tokensByLevel.level3 = 0;
    this.lastHash = null;
    this.cachedObs = null;
  }

  getTokensByLevel(): PerceptionTokensByLevel {
    return { ...this.tokensByLevel };
  }

  async observe(
    driver: DesktopDriver,
    opts: {
      maxLevel?: PerceptionLevel;
      domText?: string;
      region?: { x: number; y: number; width: number; height: number };
      force?: boolean;
    } = {},
  ): Promise<PerceptionObservation> {
    const maxLevel: PerceptionLevel = opts.maxLevel ?? 3;
    const regionKey = opts.region ? JSON.stringify(opts.region) : 'full';
    const cacheKey = `${driver.name}:${maxLevel}:${regionKey}:${opts.domText ? computeScreenHash(opts.domText) : ''}`;

    if (
      !opts.force &&
      this.cachedObs &&
      this.cachedObs.key === cacheKey &&
      this.now() - this.cachedObs.at < this.cacheTtlMs
    ) {
      return { ...this.cachedObs.value, cached: true };
    }

    // Level 0: pure text state (0 model tokens)
    const windows = await driver.listWindows().catch(() => []);
    const active = windows.find((w) => w.isActive)?.title;
    if (maxLevel === 0) {
      const obs: PerceptionObservation = {
        level: 0,
        noChange: false,
        tokensUsed: 0,
        summary: `Active: "${active ?? 'unknown'}", ${windows.length} window(s)${opts.domText ? `, DOM ${opts.domText.length}ch` : ''}`,
        activeWindowTitle: active,
        openWindows: windows.map((w) => `${w.title} (${w.processName})`),
        domText: opts.domText,
        cached: false,
      };
      this.cachedObs = { key: cacheKey, at: this.now(), value: obs };
      return obs;
    }

    // Level 1: cheap local hash/diff change detection (0 model tokens if unchanged)
    const shot = await driver.screenshot();
    if (!opts.force && this.lastHash && shot.hash === this.lastHash) {
      const obs: PerceptionObservation = {
        level: 1,
        noChange: true,
        tokensUsed: 0,
        summary: 'no change',
        activeWindowTitle: shot.activeWindowTitle ?? active,
        openWindows: windows.map((w) => `${w.title} (${w.processName})`),
        cached: false,
      };
      this.cachedObs = { key: cacheKey, at: this.now(), value: obs };
      return obs;
    }
    this.lastHash = shot.hash;

    if (maxLevel === 1) {
      const obs: PerceptionObservation = {
        level: 1,
        noChange: false,
        tokensUsed: 0,
        summary: `Screen changed (${shot.hash})`,
        activeWindowTitle: shot.activeWindowTitle ?? active,
        openWindows: windows.map((w) => `${w.title} (${w.processName})`),
        uiElements: shot.uiElements,
        domText: opts.domText,
        cached: false,
      };
      this.cachedObs = { key: cacheKey, at: this.now(), value: obs };
      return obs;
    }

    // Level 2: local OCR of region (0 cloud model tokens)
    if (maxLevel === 2) {
      const ocrText = this.options.ocrRunner
        ? await this.options.ocrRunner.ocr(opts.region).catch(() => '')
        : (shot.visibleText ?? '');
      const obs: PerceptionObservation = {
        level: 2,
        noChange: false,
        tokensUsed: 0,
        summary: `Local OCR extracted ${ocrText.length} chars`,
        activeWindowTitle: shot.activeWindowTitle ?? active,
        openWindows: windows.map((w) => `${w.title} (${w.processName})`),
        uiElements: shot.uiElements,
        ocrText,
        domText: opts.domText,
        cached: false,
      };
      this.cachedObs = { key: cacheKey, at: this.now(), value: obs };
      return obs;
    }

    // Level 3: cropped/downscaled vision screenshot
    const imgTokens = estimateImageTokens(
      opts.region?.width ?? shot.width,
      opts.region?.height ?? shot.height,
    );
    this.tokensByLevel.level3 += imgTokens;

    const obs: PerceptionObservation = {
      level: 3,
      noChange: false,
      tokensUsed: imgTokens,
      summary: `Vision frame ${shot.width}x${shot.height} (~${imgTokens} tokens)`,
      activeWindowTitle: shot.activeWindowTitle ?? active,
      openWindows: windows.map((w) => `${w.title} (${w.processName})`),
      uiElements: shot.uiElements,
      domText: opts.domText,
      screenshot: shot,
      cached: false,
    };
    this.cachedObs = { key: cacheKey, at: this.now(), value: obs };
    return obs;
  }
}
