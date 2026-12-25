import type { ProactiveRemarkView } from '../../shared/types';

export type SpeakUpLevel = 'off' | 'important' | 'helpful';
export type ProactiveTriggerKind = ProactiveRemarkView['triggerKind'];

export interface ProactiveContext {
  speakUpLevel: SpeakUpLevel;
  inCall?: boolean;
  isFullscreen?: boolean;
  isTyping?: boolean;
}

const IMPORTANT_TRIGGERS = new Set<ProactiveTriggerKind>([
  'watcher',
  'reminder',
  'task_status',
]);

/**
 * Calm, never-annoying proactive speaking controller (Phase 7 Stage 4).
 * - Hard rate limit: max 3 unprompted remarks per rolling 60-minute window.
 * - Suppressed during calls, fullscreen apps/video, or active typing.
 * - "abhi nahi" snoozes remarks (default 30 min) and tracks dismissals per trigger kind.
 * - Offer only — never executes actions automatically.
 */
export class ProactiveNotifier {
  private readonly now: () => number;
  private readonly maxPerHour: number;
  private remarkTimestamps: number[] = [];
  private snoozedUntil = 0;
  private dismissedByKind = new Map<ProactiveTriggerKind, number>();
  private lastRemark: ProactiveRemarkView | null = null;

  constructor(opts: { now?: () => number; maxPerHour?: number } = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.maxPerHour = opts.maxPerHour ?? 3;
  }

  getLastRemark(): ProactiveRemarkView | null {
    return this.lastRemark ? { ...this.lastRemark } : null;
  }

  getDismissedCounts(): Record<string, number> {
    return Object.fromEntries(this.dismissedByKind.entries());
  }

  snooze(durationMs = 30 * 60 * 1000, kind?: ProactiveTriggerKind): void {
    this.snoozedUntil = this.now() + durationMs;
    if (kind) {
      this.dismissedByKind.set(kind, (this.dismissedByKind.get(kind) ?? 0) + 1);
    } else if (this.lastRemark) {
      const k = this.lastRemark.triggerKind;
      this.dismissedByKind.set(k, (this.dismissedByKind.get(k) ?? 0) + 1);
    }
    if (this.lastRemark) {
      this.lastRemark = {
        ...this.lastRemark,
        snoozedUntil: new Date(this.snoozedUntil).toISOString(),
      };
    }
  }

  shouldAllow(triggerKind: ProactiveTriggerKind, ctx: ProactiveContext): { ok: boolean; reason?: string } {
    if (ctx.speakUpLevel === 'off') return { ok: false, reason: 'speak-up disabled' };
    if (ctx.speakUpLevel === 'important' && !IMPORTANT_TRIGGERS.has(triggerKind)) {
      return { ok: false, reason: 'non-important trigger filtered by Important-only mode' };
    }
    if (ctx.inCall) return { ok: false, reason: 'in a call' };
    if (ctx.isFullscreen) return { ok: false, reason: 'fullscreen mode' };
    if (ctx.isTyping) return { ok: false, reason: 'user is typing' };

    const nowMs = this.now();
    if (nowMs < this.snoozedUntil) return { ok: false, reason: 'snoozed' };

    // Learned dismissal reduction: after 3 dismissals of a non-watcher kind, stay quiet
    const dismissed = this.dismissedByKind.get(triggerKind) ?? 0;
    if (triggerKind !== 'watcher' && triggerKind !== 'reminder' && dismissed >= 3) {
      return { ok: false, reason: `reduced after ${dismissed} dismissals` };
    }

    const hourAgo = nowMs - 60 * 60 * 1000;
    this.remarkTimestamps = this.remarkTimestamps.filter((t) => t > hourAgo);
    if (this.remarkTimestamps.length >= this.maxPerHour) {
      return { ok: false, reason: 'hourly rate limit reached (3/hr)' };
    }
    return { ok: true };
  }

  emit(
    triggerKind: ProactiveTriggerKind,
    message: string,
    ctx: ProactiveContext,
    offeredAction?: string,
  ): { emitted: boolean; reason?: string; remark?: ProactiveRemarkView } {
    const check = this.shouldAllow(triggerKind, ctx);
    if (!check.ok) return { emitted: false, reason: check.reason };
    const nowMs = this.now();
    this.remarkTimestamps.push(nowMs);
    const remark: ProactiveRemarkView = {
      id: `pro_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      triggerKind,
      message: message.trim().slice(0, 220),
      offeredAction,
      createdAt: new Date(nowMs).toISOString(),
    };
    this.lastRemark = remark;
    return { emitted: true, remark };
  }
}

export function isSnoozePhrase(text: string): boolean {
  const norm = text.trim().toLowerCase().replace(/[.!?,।]+$/g, '');
  return /^(?:abhi\s+nahi|baad\s+mein|not\s+now|later|snooze|अभी\s+नहीं|बाद\s+में)$/i.test(norm);
}

export function isObservationPausePhrase(text: string): boolean {
  const norm = text.trim().toLowerCase().replace(/[.!?,।]+$/g, '');
  return /^(?:(?:hey\s+)?zyp[, ]+)?(?:mat\s+dekho|screen\s+mat\s+dekho|don'?t\s+watch|stop\s+watching|pause\s+observation|मत\s+देखो|स्क्रीन\s+मत\s+देखो)$/i.test(
    norm,
  );
}

export function isObservationResumePhrase(text: string): boolean {
  const norm = text.trim().toLowerCase().replace(/[.!?,।]+$/g, '');
  return /^(?:(?:hey\s+)?zyp[, ]+)?(?:ab\s+dekho|screen\s+dekho|start\s+watching|resume\s+observation|अब\s+देखो)$/i.test(
    norm,
  );
}

export function isScreenQuestionPhrase(text: string): { kind: 'explain' | 'summarize' | 'translate' | 'reply' | 'read_aloud' } | null {
  const norm = text.trim().toLowerCase().replace(/[.!?,।]+$/g, '');
  if (/^(?:ye\s+kya\s+hai|yeh\s+kya\s+hai|what\s+is\s+this|explain\s+(?:this|this\s+error|the\s+screen)|isko\s+samjhao|यह\s+क्या\s+है|इसे\s+समझाओ)$/i.test(norm)) {
    return { kind: 'explain' };
  }
  if (/^(?:summarize|summarise|is\s+page\s+ko\s+summarize|summary\s+batao|summarize\s+this\s+page)$/i.test(norm)) {
    return { kind: 'summarize' };
  }
  if (/^(?:translate\s+this|isko\s+translate\s+karo|hindi\s+mein\s+batao|english\s+mein\s+batao)$/i.test(norm)) {
    return { kind: 'translate' };
  }
  if (/^(?:draft\s+a\s+reply|reply\s+draft\s+karo|iska\s+jawab\s+likho)$/i.test(norm)) {
    return { kind: 'reply' };
  }
  if (/^(?:read\s+aloud|padh\s+ke\s+sunao|isko\s+padho|read\s+this)$/i.test(norm)) {
    return { kind: 'read_aloud' };
  }
  return null;
}

export function isMidTaskRedirectPhrase(text: string): { kind: 'redirect' | 'wait' | 'resume'; newCommand?: string } | null {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  if (/^(?:wait|hold\s+on|ruk\s+jao|pause|thoda\s+ruko|रुक\s+जाओ)[.!।]*$/i.test(lower)) {
    return { kind: 'wait' };
  }
  if (/^(?:wapas\s+purana\s+kaam|resume\s+previous|continue\s+previous|pehle\s+wala\s+kaam\s+karo|resume)[.!।]*$/i.test(lower)) {
    return { kind: 'resume' };
  }
  const m =
    trimmed.match(/^(?:nahi|nahin|no)[, ]+(?:doosra\s+wala|instead)\s+(.+)$/i) ??
    trimmed.match(/^(?:pehle\s+ye\s+karo|first\s+do\s+this|pehle)\s*[:,-]?\s*(.+)$/i);
  if (m?.[1]?.trim()) {
    return { kind: 'redirect', newCommand: m[1].trim() };
  }
  return null;
}
