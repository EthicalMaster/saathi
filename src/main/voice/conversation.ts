/**
 * Stage 3: Continuous conversation helpers — sleep/wake detection, non-addressed
 * background/TV speech gating, editable auto-sleep timer, and preferred audio
 * device selection (headphones/external mic first, laptop fallback).
 */

export const DEFAULT_AUTO_SLEEP_SEC = 120;

export function isSleepPhrase(text: string): boolean {
  const norm = text.trim().toLowerCase().replace(/[.!?,।]+$/g, '').trim();
  return /^(?:(?:zyp|zip|jip|hey zyp)[, ]+)?(?:bas|bas karo|so jao|sleep|go to sleep|stop listening|sunna band karo|mute mic|बस|बस करो|सो जाओ|ज़िप सो जाओ|सुनना बंद करो)$/i.test(
    norm,
  );
}

export function isWakePhrase(text: string): boolean {
  const norm = text.trim().toLowerCase().replace(/[.!?,।]+$/g, '').trim();
  return /^(?:(?:hey|hi|hello|ok|okay)\s+)?(?:zyp|zip|jip|syp|ज़िप|जिप)(?:\s|$|[,!?.])/i.test(norm);
}

const ACTION_OR_DIRECT_CUE_RE =
  /\b(open|close|quit|scroll|volume|mute|unmute|play|pause|next|prev|previous|search|google|youtube|tab|window|minimize|maximize|snap|screenshot|clipboard|timer|lock|sleep|settings|folder|dashboard|write|type|code|fix|save|run|stop|ruko|bas|yes|no|haan|nahi|ok|okay|kholo|band|banao|likho|badhao|kam|chalao|dikhao|batao|karo|isme|usme|wahi|phir|nahi)\b|[\u0900-\u097F]/i;

/**
 * Guard against TV/background chatter triggering actions during continuous listening.
 */
export function isAddressedToAssistant(
  text: string,
  opts: {
    inFollowUpWindow: boolean;
    hasWakeWord?: boolean;
    noSpeechProb?: number;
    avgLogProb?: number;
  },
): { addressed: boolean; reason?: string } {
  const cleaned = text.trim();
  if (!cleaned) return { addressed: false, reason: 'empty' };
  if (opts.noSpeechProb !== undefined && opts.noSpeechProb > 0.4) {
    return { addressed: false, reason: 'low speech probability (background noise)' };
  }
  if (opts.avgLogProb !== undefined && opts.avgLogProb < -0.75) {
    return { addressed: false, reason: 'low transcription confidence' };
  }
  if (opts.hasWakeWord || isWakePhrase(cleaned) || isSleepPhrase(cleaned)) {
    return { addressed: true };
  }
  if (opts.inFollowUpWindow) {
    // Immediately after Zyp speaks, accept concise direct replies or commands
    if (cleaned.split(/\s+/).length <= 18) return { addressed: true };
  }
  if (ACTION_OR_DIRECT_CUE_RE.test(cleaned)) {
    return { addressed: true };
  }
  return { addressed: false, reason: 'does not appear addressed to assistant' };
}

export class AutoSleepController {
  private lastActivityAt = Date.now();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private active = false;

  constructor(
    private timeoutMs: number,
    private readonly onSleep: () => void,
  ) {}

  setTimeoutMs(ms: number): void {
    this.timeoutMs = Math.max(10_000, Math.min(900_000, ms));
    if (this.active) this.schedule();
  }

  getTimeoutMs(): number {
    return this.timeoutMs;
  }

  touch(nowMs = Date.now()): void {
    this.lastActivityAt = nowMs;
    if (this.active) this.schedule();
  }

  start(nowMs = Date.now()): void {
    this.active = true;
    this.lastActivityAt = nowMs;
    this.schedule();
  }

  stop(): void {
    this.active = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  isActive(): boolean {
    return this.active;
  }

  checkExpired(nowMs = Date.now()): boolean {
    if (this.active && nowMs - this.lastActivityAt >= this.timeoutMs) {
      this.stop();
      this.onSleep();
      return true;
    }
    return false;
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.checkExpired();
    }, this.timeoutMs);
  }
}

export interface SimpleAudioDevice {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
}

const HEADPHONE_EXTERNAL_RE =
  /\b(headphone|headset|airpods|earbuds|buds|bluetooth|bt|wireless|usb|external|jabra|sony|bose|boat|oneplus|realme|sennheiser|hyperx|logitech|razer|rode|blue yeti)\b/i;

const BUILTIN_RE = /\b(internal|built[- ]?in|integrated|microphone array|realtek|laptop)\b/i;

export function isHeadphoneLabel(label: string): boolean {
  return HEADPHONE_EXTERNAL_RE.test(label);
}

/**
 * Prefer connected headphones/external mic; respect explicit user device if still plugged in;
 * fall back cleanly to laptop mic/speakers when unplugged.
 */
export function pickPreferredAudioDevice(
  devices: SimpleAudioDevice[],
  kind: 'audioinput' | 'audiooutput',
  preferredDeviceId?: string,
): { deviceId: string | undefined; label: string; isHeadphone: boolean } {
  const candidates = devices.filter((d) => d.kind === kind && d.deviceId !== 'communications');
  if (candidates.length === 0) {
    return { deviceId: undefined, label: 'system-default', isHeadphone: false };
  }
  if (preferredDeviceId) {
    const exact = candidates.find((d) => d.deviceId === preferredDeviceId);
    if (exact) {
      return {
        deviceId: exact.deviceId,
        label: exact.label || exact.deviceId,
        isHeadphone: isHeadphoneLabel(exact.label),
      };
    }
  }
  const scored = [...candidates].sort((a, b) => {
    const score = (d: SimpleAudioDevice) => {
      if (isHeadphoneLabel(d.label)) return 3;
      if (d.deviceId !== 'default' && !BUILTIN_RE.test(d.label)) return 2;
      if (BUILTIN_RE.test(d.label)) return 1;
      return 0;
    };
    return score(b) - score(a);
  });
  const best = scored[0]!;
  return {
    deviceId: best.deviceId === 'default' ? undefined : best.deviceId,
    label: best.label || 'system-default',
    isHeadphone: isHeadphoneLabel(best.label),
  };
}

/**
 * Detects whether the user likely took over the mouse/keyboard outside Zyp's own
 * driver actions and outside Zyp's own UI controls (e.g. minimizing the floating bar).
 */
export function shouldPauseForUserInput(params: {
  lastDriverActionAt: number;
  cursorDistancePx: number;
  systemIdleSec: number;
  /** True when the cursor is currently over Zyp's floating orb, bar, or Dashboard window. */
  cursorOverSelfWindow?: boolean;
  /** Timestamp of the user's most recent interaction with Zyp's own windows/controls. */
  lastSelfUiInteractionAt?: number;
  nowMs?: number;
}): boolean {
  const now = params.nowMs ?? Date.now();
  // Never pause before Zyp has actually performed a real desktop action in this task
  if (params.lastDriverActionAt <= 0) return false;
  // Never pause when the user is hovering or clicking Zyp's own toggle, bar, or Dashboard
  if (params.cursorOverSelfWindow) return false;
  if (
    params.lastSelfUiInteractionAt &&
    params.lastSelfUiInteractionAt > 0 &&
    now - params.lastSelfUiInteractionAt < 3500
  ) {
    return false;
  }
  const msSinceDriver = now - params.lastDriverActionAt;
  if (msSinceDriver < 1800) return false; // Ignore cursor movement caused by our own action
  if (params.cursorDistancePx >= 120) return true;
  if (params.systemIdleSec === 0 && msSinceDriver >= 2500) return true;
  return false;
}
