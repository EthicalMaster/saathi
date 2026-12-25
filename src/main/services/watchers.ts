import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { WatcherView } from '../../shared/types';
import { WatcherConditionSchema, type WatcherCondition } from './executor';

const PersistedWatcherSchema = z.object({
  id: z.string(),
  label: z.string().min(1),
  condition: WatcherConditionSchema,
  status: z.enum(['watching', 'triggered', 'cancelled', 'expired']).default('watching'),
  nextAction: z.string().optional(),
  autoActLowRisk: z.boolean().default(false),
  createdAt: z.string(),
  expiresAt: z.string(),
  triggeredAt: z.string().optional(),
});

export type PersistedWatcher = z.infer<typeof PersistedWatcherSchema>;

export interface WatcherEnv {
  openWindows: Array<{ title: string; processName: string; url?: string }>;
  visibleText?: string;
}

function describeConditionTarget(c: WatcherCondition): string {
  switch (c.kind) {
    case 'window_appears':
    case 'window_closes':
      return c.titleContains;
    case 'process_exists':
    case 'process_exits':
      return c.processName;
    case 'file_exists':
    case 'file_stable':
      return c.filePath;
    case 'ocr_contains':
      return c.text;
    case 'url_matches':
      return c.pattern;
    case 'region_changed':
      return c.previousHash;
    case 'build_failed':
      return c.appOrTitle;
  }
}

/**
 * Parses natural Hindi/English/Hinglish watch requests into zero-token local watcher conditions.
 */
export function parseWatcherRequest(raw: string): { label: string; condition: WatcherCondition; nextAction?: string } | null {
  const cmd = raw.trim();
  if (/^(?:jab|when)\s+(?:download)\s+(?:ho\s+jaye|complete|finish|finishes)\s*(?:to\s+batana|tell\s+me|let\s+me\s+know)?/i.test(cmd)) {
    return {
      label: 'Download finished',
      condition: { kind: 'ocr_contains', text: 'download_finished' },
      nextAction: 'Open Downloads folder',
    };
  }
  const buildRe = /^(?:jab\s+)?build\s+fail\s*(?:ho\s+to\s+dekhna|batana|tell\s+me|watch)?/i;
  if (buildRe.test(cmd) || /watch\s+for\s+build\s+fail/i.test(cmd)) {
    return {
      label: 'Build failure watch',
      condition: { kind: 'build_failed', appOrTitle: 'vscode' },
      nextAction: 'Summarize build error',
    };
  }
  const closeRe = cmd.match(/^(?:tell me when|jab)\s+([a-z0-9 ._()-]+?)\s+(?:closes|exits|band ho jaye|exit ho jaye)/i);
  if (closeRe?.[1]) {
    const name = closeRe[1].trim();
    return {
      label: `Wait for ${name} to close`,
      condition: { kind: 'process_exits', processName: name },
    };
  }
  const fileRe = cmd.match(/^(?:watch\s+(?:for\s+)?file|jab\s+file\s+aaye)\s+(.+)$/i);
  if (fileRe?.[1]) {
    const fp = fileRe[1].trim().replace(/^["']|["']$/g, '');
    return {
      label: `File ready: ${path.basename(fp)}`,
      condition: { kind: 'file_exists', filePath: fp },
    };
  }
  return null;
}

const RISKY_NEXT_ACTION_RE = /\b(send|pay|book|submit|delete|remove|format|force\s*close|purchase|transfer)\b/i;

/**
 * Persistent local watcher manager extending `WatcherCondition` from `executor.ts`.
 * Zero model calls while waiting; survives restarts; fires once per watcher.
 */
export class WatcherManager {
  private readonly filePath?: string;
  private readonly now: () => number;
  private watchers: PersistedWatcher[] = [];
  private fileSizes = new Map<string, { size: number; stableSince: number }>();

  constructor(opts: { dataDir?: string; now?: () => number } = {}) {
    this.now = opts.now ?? (() => Date.now());
    if (opts.dataDir) {
      this.filePath = path.join(opts.dataDir, 'watchers.json');
      this.load();
    }
  }

  load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const parsed = z.array(PersistedWatcherSchema).parse(JSON.parse(fs.readFileSync(this.filePath, 'utf8')));
      this.watchers = parsed;
    } catch {
      this.watchers = [];
    }
  }

  private save(): void {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(this.watchers, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  add(input: {
    label: string;
    condition: WatcherCondition;
    timeoutMs?: number;
    nextAction?: string;
    autoActLowRisk?: boolean;
  }): PersistedWatcher {
    const nowMs = this.now();
    // Risky next actions are NEVER auto-executed even if requested in advance
    const safeAutoAct =
      Boolean(input.autoActLowRisk && input.nextAction && !RISKY_NEXT_ACTION_RE.test(input.nextAction));
    const entry: PersistedWatcher = {
      id: `watch_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      label: input.label.trim().slice(0, 120),
      condition: input.condition,
      status: 'watching',
      nextAction: input.nextAction?.trim().slice(0, 160),
      autoActLowRisk: safeAutoAct,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + (input.timeoutMs ?? 60 * 60 * 1000)).toISOString(),
    };
    this.watchers.unshift(entry);
    if (this.watchers.length > 50) this.watchers.length = 50;
    this.save();
    return entry;
  }

  cancel(id: string): boolean {
    const w = this.watchers.find((x) => x.id === id);
    if (!w || w.status !== 'watching') return false;
    w.status = 'cancelled';
    this.save();
    return true;
  }

  list(): PersistedWatcher[] {
    return [...this.watchers];
  }

  listViews(): WatcherView[] {
    return this.watchers.map((w) => ({
      id: w.id,
      label: w.label,
      conditionKind: w.condition.kind,
      target: describeConditionTarget(w.condition),
      status: w.status,
      nextAction: w.nextAction,
      autoActLowRisk: w.autoActLowRisk,
      createdAt: w.createdAt,
      expiresAt: w.expiresAt,
      triggeredAt: w.triggeredAt,
    }));
  }

  private evaluateCondition(c: WatcherCondition, env: WatcherEnv, nowMs: number): boolean {
    const wins = env.openWindows;
    const textLower = (env.visibleText ?? '').toLowerCase();
    switch (c.kind) {
      case 'window_appears':
        return wins.some((w) => w.title.toLowerCase().includes(c.titleContains.toLowerCase()));
      case 'window_closes':
        return !wins.some((w) => w.title.toLowerCase().includes(c.titleContains.toLowerCase()));
      case 'process_exists':
        return wins.some((w) => w.processName.toLowerCase().includes(c.processName.toLowerCase()));
      case 'process_exits':
        return !wins.some((w) => w.processName.toLowerCase().includes(c.processName.toLowerCase()));
      case 'file_exists':
        return fs.existsSync(c.filePath);
      case 'file_stable': {
        if (!fs.existsSync(c.filePath)) return false;
        const size = fs.statSync(c.filePath).size;
        const prev = this.fileSizes.get(c.filePath);
        if (!prev || prev.size !== size) {
          this.fileSizes.set(c.filePath, { size, stableSince: nowMs });
          return false;
        }
        return nowMs - prev.stableSince >= c.stableMs;
      }
      case 'ocr_contains':
        return textLower.includes(c.text.toLowerCase());
      case 'url_matches':
        return wins.some((w) => (w.url ?? '').toLowerCase().includes(c.pattern.toLowerCase()));
      case 'build_failed':
        return (
          wins.some(
            (w) =>
              w.processName.toLowerCase().includes(c.appOrTitle.toLowerCase()) ||
              w.title.toLowerCase().includes(c.appOrTitle.toLowerCase()),
          ) && /\b(build failed|error ts\d+|compilation failed|syntaxerror|failed with exit code)\b/i.test(textLower)
        );
      case 'region_changed':
        return false;
    }
  }

  /**
   * Checks active watchers purely locally (0 model calls).
   * Fires each matching watcher exactly once.
   */
  tick(env: WatcherEnv): PersistedWatcher[] {
    const nowMs = this.now();
    const fired: PersistedWatcher[] = [];
    let dirty = false;

    for (const w of this.watchers) {
      if (w.status !== 'watching') continue;
      if (nowMs >= Date.parse(w.expiresAt)) {
        w.status = 'expired';
        dirty = true;
        continue;
      }
      if (this.evaluateCondition(w.condition, env, nowMs)) {
        w.status = 'triggered';
        w.triggeredAt = new Date(nowMs).toISOString();
        fired.push({ ...w });
        dirty = true;
      }
    }

    if (dirty) this.save();
    return fired;
  }
}
