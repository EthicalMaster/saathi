/**
 * Stage 4: Hands-free Auto voice mode utilities.
 * - Whisper hallucination filter (silence artefacts, repeated tokens, high no_speech_prob, low avg_logprob)
 * - Echo protection (discard transcripts matching Saathi's own TTS speech)
 * - High-priority stop/barge-in keyword detector ("ruko", "stop", "chup", "band karo", "cancel")
 * - Voice state machine (idle, listening, thinking, acting, speaking, paused_quota, error)
 */

export type VoiceMode = 'ptt' | 'wake' | 'auto';

export type VoiceState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'acting'
  | 'speaking'
  | 'paused_quota'
  | 'error';

export const MIN_SPEECH_MS = 400;
export const AUTO_IDLE_STANDBY_MS = 20_000;

const WHISPER_HALLUCINATION_PHRASES = new Set([
  'thank you',
  'thanks for watching',
  'thank you for watching',
  'please subscribe',
  'like and subscribe',
  'subtitles by the amara.org community',
  'you',
  'you know',
  "i don't know",
  "i i don't know",
  'okay',
  'ok',
  'bye',
  'bye bye',
  'amen',
  'music',
  '[music]',
  '(music)',
  'silence',
  '[silence]',
  '(silence)',
  '[blank_audio]',
  '(blank audio)',
  'cough',
  'laughter',
  'hmm',
  'hm',
  'uh',
  'um',
  'ah',
  'eh',
  'oh',
  'huh',
  'shh',
]);

// Scripts commonly emitted by Whisper on pure silence / keyboard clicks when expecting EN/HI/Hinglish
const UNEXPECTED_HALLUCINATION_SCRIPT_RE =
  /[\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0370-\u03FF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/u;

export interface WhisperSegmentMeta {
  text: string;
  noSpeechProb?: number;
  avgLogProb?: number;
  compressionRatio?: number;
  durationMs?: number;
  language?: string;
}

/**
 * Drops common Whisper silence/keyboard-click hallucinations and tiny audio blips (<400 ms).
 */
export function filterWhisperHallucination(meta: WhisperSegmentMeta): {
  keep: boolean;
  reason?: string;
} {
  const cleaned = meta.text.trim();
  if (!cleaned) return { keep: false, reason: 'empty transcript' };
  if (!/[\p{L}\p{N}]/u.test(cleaned)) {
    return { keep: false, reason: 'punctuation-only transcript' };
  }
  if (meta.durationMs !== undefined && meta.durationMs < MIN_SPEECH_MS) {
    return { keep: false, reason: `too short (${meta.durationMs}ms < ${MIN_SPEECH_MS}ms)` };
  }
  if (meta.noSpeechProb !== undefined && meta.noSpeechProb > 0.55) {
    return { keep: false, reason: `high no_speech_prob (${meta.noSpeechProb.toFixed(2)})` };
  }
  if (meta.avgLogProb !== undefined && meta.avgLogProb < -1.0) {
    return { keep: false, reason: `low avg_logprob (${meta.avgLogProb.toFixed(2)})` };
  }
  if (meta.compressionRatio !== undefined && meta.compressionRatio > 2.4) {
    return { keep: false, reason: `high compression_ratio (${meta.compressionRatio.toFixed(2)})` };
  }
  const lang = (meta.language ?? 'auto').toLowerCase();
  if (
    (lang === 'auto' || lang === 'en' || lang === 'hi' || lang === 'hinglish') &&
    UNEXPECTED_HALLUCINATION_SCRIPT_RE.test(cleaned)
  ) {
    return { keep: false, reason: 'unexpected script hallucination' };
  }
  const lower = cleaned.toLowerCase().replace(/\s+/g, ' ');
  const stripped = lower.replace(/^[.,!?;:'"()[\]—–-]+|[.,!?;:'"()[\]—–-]+$/g, '').trim();
  if (WHISPER_HALLUCINATION_PHRASES.has(lower) || WHISPER_HALLUCINATION_PHRASES.has(stripped)) {
    return { keep: false, reason: `known hallucination phrase ("${stripped || lower}")` };
  }
  // Detect repeated token/word loops like "hello hello hello hello" or "I I don't know"
  const tokens = lower.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  if (tokens.length === 0) {
    return { keep: false, reason: 'no alphanumeric tokens' };
  }
  if (tokens.length >= 3 && new Set(tokens).size === 1) {
    return { keep: false, reason: 'repeated single token loop' };
  }
  if (tokens.length >= 6 && new Set(tokens).size / tokens.length <= 0.34) {
    return { keep: false, reason: 'repetitive hallucination loop' };
  }
  if (tokens.length <= 5 && /\b(i|uh|um|ah|eh|hm|hmm|the|a)\s+\1\b/i.test(stripped)) {
    return { keep: false, reason: 'stuttered filler hallucination' };
  }
  return { keep: true };
}

/**
 * Highest-priority local voice stop keywords (works as barge-in while speaking).
 */
export function isVoiceStopPhrase(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  return /^(?:saathi[, ]+)?(?:ruko|stop|chup|band karo|cancel|bas|ruk jao|chup ho jao|रोको|चुप|बंद करो|रुक जाओ)[!., ]*$/i.test(
    normalized,
  );
}

/**
 * Echo gate: returns true if a transcript looks like Saathi hearing its own TTS output.
 */
export function isSelfTtsEcho(transcript: string, lastSpokenText: string): boolean {
  if (!lastSpokenText.trim() || !transcript.trim()) return false;
  if (isVoiceStopPhrase(transcript)) return false; // Stop barge-in always wins!
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const a = norm(transcript);
  const b = norm(lastSpokenText);
  if (!a || !b) return false;
  if (b.includes(a) || a.includes(b)) return true;

  const aWords = new Set(a.split(' ').filter((w) => w.length >= 2));
  const bWords = new Set(b.split(' ').filter((w) => w.length >= 2));
  if (aWords.size === 0) return false;
  let overlap = 0;
  for (const w of aWords) {
    if (bWords.has(w)) overlap += 1;
  }
  return overlap / aWords.size >= 0.7;
}

/**
 * Trim TTS reply to at most 2 concise sentences (Stage 4.5).
 */
export function shortenSpeechReply(text: string, maxSentences = 2): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const sentences = cleaned.match(/[^.!?।]+[.!?।]?/g) ?? [cleaned];
  return sentences
    .slice(0, maxSentences)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
}

export class VoiceStateMachine {
  private state: VoiceState = 'idle';
  private mode: VoiceMode = 'ptt';
  private muted = false;
  private lastSpokenText = '';
  private lastActivityAt = Date.now();
  private readonly listeners = new Set<(state: VoiceState, mode: VoiceMode) => void>();

  constructor(initialMode: VoiceMode = 'ptt') {
    this.mode = initialMode;
  }

  getState(): VoiceState {
    return this.state;
  }

  getMode(): VoiceMode {
    return this.mode;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMode(mode: VoiceMode): void {
    this.mode = mode;
    this.lastActivityAt = Date.now();
    this.emit();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && this.state === 'listening') {
      this.transition('idle');
    }
    this.emit();
  }

  setLastSpokenText(text: string): void {
    this.lastSpokenText = text;
  }

  shouldAcceptTranscript(meta: WhisperSegmentMeta): {
    action: 'accept' | 'stop' | 'drop';
    reason?: string;
  } {
    if (this.muted) return { action: 'drop', reason: 'mic muted' };
    if (isVoiceStopPhrase(meta.text)) {
      return { action: 'stop', reason: 'voice stop keyword' };
    }
    if (this.state === 'speaking') {
      return { action: 'drop', reason: 'echo gate active while speaking' };
    }
    if (isSelfTtsEcho(meta.text, this.lastSpokenText)) {
      return { action: 'drop', reason: 'matched self TTS echo' };
    }
    const filtered = filterWhisperHallucination(meta);
    if (!filtered.keep) {
      return { action: 'drop', reason: filtered.reason };
    }
    this.lastActivityAt = Date.now();
    return { action: 'accept' };
  }

  checkIdleTimeout(nowMs = Date.now()): boolean {
    if (this.mode === 'auto' && this.state === 'listening' && nowMs - this.lastActivityAt >= AUTO_IDLE_STANDBY_MS) {
      this.transition('idle');
      return true;
    }
    return false;
  }

  transition(next: VoiceState): void {
    this.state = next;
    this.lastActivityAt = Date.now();
    this.emit();
  }

  emergencyStop(): void {
    this.state = 'idle';
    this.lastSpokenText = '';
    this.emit();
  }

  subscribe(cb: (state: VoiceState, mode: VoiceMode) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb(this.state, this.mode);
  }
}
