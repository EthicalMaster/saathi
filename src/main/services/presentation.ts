import {
  buildFriendlyReply,
  classifyRawError,
  hasRawErrorLeak,
  type FailureClass,
  type ReplyLanguage,
} from './replyEngine';

export type InternalCancelReason = 'preview' | 'race' | 'superseded';

export class InternalCancelError extends Error {
  readonly internalCancel = true;
  readonly reason: InternalCancelReason;

  constructor(reason: InternalCancelReason) {
    super(`Internal cancel (${reason})`);
    this.name = 'InternalCancelError';
    this.reason = reason;
  }
}

export function isInternalCancel(err: unknown): boolean {
  if (err instanceof InternalCancelError) return true;
  if (typeof err === 'object' && err !== null && 'internalCancel' in err) {
    return Boolean((err as { internalCancel?: unknown }).internalCancel);
  }
  return false;
}

const TECHNICAL_SPEECH_PATTERNS = [
  /\b(?:gemini|groq|openrouter|anthropic|deepseek|ollama|openai)\s+(?:request|api|error|failed|aborted|timed?\s*out)/i,
  /\brequest\s+aborted\b/i,
  /\bAbortError\b/i,
  /\ball\s+providers\s+in\s+chain\b/i,
  /\bwall[- ]time\s+budget\s+exceeded\b/i,
  /\btoken\s+budget\s+exceeded\b/i,
  /\bcircuit\s+(?:breaker\s+)?open\b/i,
  /\bINVALID_ARGUMENT\b/i,
  /\bECONNREFUSED\b|\bENOTFOUND\b|\bEACCES\b|\bEPERM\b|\bENOENT\b/i,
  /\bHTTP\s*[45]\d{2}\b/i,
  /\bstatus\s*code\s*\d{3}\b/i,
  /\b(?:TypeError|ReferenceError|SyntaxError|ProviderError|Error:)\b/i,
  /\[object Object\]/i,
  /\bundefined\b/i,
  /\bstack\s*trace\b/i,
  /\bat\s+[A-Za-z0-9_.]+\s+\([^)]+:\d+:\d+\)/,
  /\b\d+ms\b/i,
  /\{[\s\S]*"[a-z_]+":[\s\S]*\}/i,
];

export function looksTechnical(text: string): boolean {
  if (!text.trim()) return false;
  if (hasRawErrorLeak(text)) return true;
  return TECHNICAL_SPEECH_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

export interface PresentedFailure {
  message: string;
  failureClass: FailureClass;
  done: string[];
  notDone: string[];
  nextStep: string;
}

const SLOW_WAITING_LINES: Record<ReplyLanguage, string[]> = {
  hinglish: [
    'Thoda time lag raha hai, ruko.',
    'Ek second aur, abhi check kar raha hoon.',
    'Thoda slow chal raha hai — chal raha hai, cancel kar sakte ho.',
  ],
  hi: [
    'थोड़ा समय लग रहा है, रुकिए।',
    'बस एक पल और, देख रहा हूँ।',
    'थोड़ा धीरे चल रहा है — काम जारी है।',
  ],
  en: [
    'Taking a moment, hold on.',
    'Still working on it — one more second.',
    'Running a bit slow, hang tight. You can cancel anytime.',
  ],
};

let waitIdx = 0;
export function getSlowWaitLine(language: ReplyLanguage = 'hinglish'): string {
  const pool = SLOW_WAITING_LINES[language];
  return pool[waitIdx++ % pool.length]!;
}

/**
 * Single human-only boundary for ALL errors, aborts, timeouts, HTTP errors, and provider messages.
 * Guarantees no technical jargon, provider internals, HTTP codes, stack traces, or raw JSON
 * ever reaches TTS, widget, dashboard status, or task card summaries.
 */
export function presentFailure(
  raw: unknown,
  options: {
    language?: ReplyLanguage;
    completedSteps?: string[];
    goal?: string;
    waitSec?: number;
  } = {},
): PresentedFailure {
  const lang: ReplyLanguage = options.language ?? 'hinglish';
  const failureClass = classifyRawError(raw);
  const friendly = buildFriendlyReply(failureClass, lang, options.waitSec);
  const done = (options.completedSteps ?? []).filter((s) => s.trim() && !looksTechnical(s));
  const notDoneLabel =
    options.goal && !looksTechnical(options.goal)
      ? options.goal
      : lang === 'hi'
        ? 'आखिरी कदम'
        : lang === 'en'
          ? 'the last step'
          : 'aakhiri step';

  let message = friendly.message;
  if (done.length > 0) {
    const doneSummary = done.slice(0, 2).join(', ');
    message =
      lang === 'hi'
        ? `${doneSummary} हो गया, लेकिन ${notDoneLabel} अभी पूरा नहीं हुआ। ${friendly.message}`
        : lang === 'en'
          ? `Done: ${doneSummary}. Could not finish ${notDoneLabel}. ${friendly.message}`
          : `${doneSummary} ho gaya, par ${notDoneLabel} abhi nahi ho paya. ${friendly.message}`;
  }

  const nextStep =
    failureClass === 'auth_missing'
      ? lang === 'hi'
        ? 'Connections खोलकर key जाँचें।'
        : lang === 'en'
          ? 'Check your key in Connections.'
          : 'Connections mein key check kar lo.'
      : failureClass === 'app_not_found'
        ? lang === 'hi'
          ? 'नाम जाँचकर फिर बोलें या ब्राउज़र में खोलें।'
          : lang === 'en'
            ? 'Check the name or ask to open it in your browser.'
            : 'Naam check karo ya browser mein kholne ko bolo.'
        : lang === 'hi'
          ? 'दोबारा कोशिश करें या दूसरा विकल्प चुनें।'
          : lang === 'en'
            ? 'Try again or switch to another option.'
            : 'Dobara try karo ya doosra option chuno.';

  // Absolute final safety net
  if (looksTechnical(message)) {
    message =
      lang === 'hi'
        ? 'अभी थोड़ी रुकावट आ गई। क्या मैं दोबारा कोशिश करूँ?'
        : lang === 'en'
          ? 'I ran into a hiccup there. Want me to try again?'
          : 'Thodi rukawat aa gayi abhi. Dobara try karun?';
  }

  return {
    message,
    failureClass,
    done,
    notDone: [notDoneLabel],
    nextStep,
  };
}

/**
 * Guard any arbitrary string destined for TTS, FloatingBar, Dashboard status, or task card.
 * If text is already natural and clean, passes through unchanged; otherwise converts via presentFailure().
 */
export function presentUserMessage(
  text: string | undefined | null,
  options: {
    language?: ReplyLanguage;
    phase?: 'idle' | 'done' | 'error' | 'aborted' | 'thinking' | 'acting' | 'listening' | 'transcribing' | 'speaking' | 'observing' | 'verifying' | 'awaiting_confirmation';
  } = {},
): string {
  const lang: ReplyLanguage = options.language ?? 'hinglish';
  const raw = String(text ?? '').trim();
  if (!raw) {
    return options.phase === 'error'
      ? presentFailure('unknown', { language: lang }).message
      : '';
  }
  if (looksTechnical(raw)) {
    return presentFailure(raw, { language: lang }).message;
  }
  return raw;
}
