import fs from 'node:fs';
import path from 'node:path';
import type { ProviderRouter } from '../providers/router';
import { presentUserMessage } from './presentation';
import type { ReplyLanguage } from './replyEngine';

export type UserMood = 'casual' | 'joking' | 'serious' | 'upset' | 'failure' | 'confirmation';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

const PERSONA_FALLBACK =
  'You are Zyp, a warm, sharp, friendly colleague. Match the user language/script (EN, Hinglish in Roman, or Hindi Devanagari). Keep action replies to 1-2 sentences. No jokes during failures, confirmations, or serious/upset moments. Never repeat openings or jokes.';

let cachedPersona: string | null = null;
export function loadPersonaPrompt(baseDir = process.cwd()): string {
  if (cachedPersona) return cachedPersona;
  try {
    const p = path.join(baseDir, 'config', 'persona.md');
    if (fs.existsSync(p)) {
      cachedPersona = fs.readFileSync(p, 'utf8').trim();
      return cachedPersona;
    }
  } catch {
    // Use built-in fallback
  }
  return PERSONA_FALLBACK;
}

export function detectUserMood(
  text: string,
  context: { isFailure?: boolean; isConfirmation?: boolean } = {},
): UserMood {
  if (context.isFailure) return 'failure';
  if (context.isConfirmation) return 'confirmation';
  const lower = text.toLowerCase();
  if (/\b(frustrated|angry|annoyed|irritating|upset|sad|stressed|tired|bakwas|pareshan|gussa|dimag kharab|hate|ugh|worst|broken)\b|परेशान|गुस्सा|थक|दुखी/i.test(lower)) {
    return 'upset';
  }
  if (/\b(urgent|important|serious|deadline|exam|hospital|bank|tax|passport|legal|emergency|interview)\b/i.test(lower)) {
    return 'serious';
  }
  if (/\b(joke|funny|haha|hehe|lol|rofl|mazaak|mazak|chutkula|hasao|bore)\b|मज़ाक|जोक|चुटकुला/i.test(lower)) {
    return 'joking';
  }
  return 'casual';
}

export function allowsHumor(mood: UserMood): boolean {
  return mood === 'casual' || mood === 'joking';
}

export function extractOpening(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .join(' ');
}

/**
 * Tracks recent assistant replies so Zyp never repeats openings or jokes across turns.
 */
export class ReplyHistory {
  private readonly replies: string[] = [];
  private readonly maxItems = 12;

  record(reply: string): void {
    const clean = reply.trim();
    if (!clean) return;
    this.replies.push(clean);
    if (this.replies.length > this.maxItems) this.replies.shift();
  }

  getRecent(): string[] {
    return [...this.replies];
  }

  getRecentOpenings(): string[] {
    return this.replies.map(extractOpening).filter(Boolean);
  }

  isRepeated(candidate: string): boolean {
    const norm = candidate.trim().toLowerCase();
    if (!norm) return false;
    if (this.replies.some((r) => r.trim().toLowerCase() === norm)) return true;
    const open = extractOpening(candidate);
    if (!open) return false;
    // Check last 4 openings so phrasing stays fresh
    return this.getRecentOpenings().slice(-4).includes(open);
  }

  pickNonRepeating(candidates: string[]): string {
    for (const c of candidates) {
      if (!this.isRepeated(c)) {
        this.record(c);
        return c;
      }
    }
    const chosen = candidates[candidates.length - 1] ?? 'Got it.';
    this.record(chosen);
    return chosen;
  }
}

const OFFLINE_CHAT_FALLBACKS: Record<ReplyLanguage, Record<'greeting' | 'praise' | 'thanks' | 'other', string[]>> = {
  en: {
    greeting: ['Hey! What are we tackling?', 'Hello there — ready when you are.', 'Good to hear you. What is up?'],
    praise: ['Glad that landed cleanly.', 'Nice — always good when things click.', 'Happy to help. Next up?'],
    thanks: ["Anytime.", 'Happy to help out.', 'No problem at all.'],
    other: ["I'm here and listening. What would you like to work on?", 'With you — tell me what you need.'],
  },
  hinglish: {
    greeting: ['Hey! Bolo, aaj kya karna hai?', 'Namaste! Ready hoon, batao.', 'Haanji, sun raha hoon — kya scene hai?'],
    praise: ['Badhiya laga sunke!', 'Sahi hai, smoothly ho gaya.', 'Chalo accha hai — aage kya karein?'],
    thanks: ['Koi baat nahi!', 'Always ready hoon.', 'Mention not — bolo aur kuch?'],
    other: ['Haan, batao kya help chahiye?', 'Main yahin hoon, bolo kya karna hai.'],
  },
  hi: {
    greeting: ['नमस्ते! बताइए, आज क्या करना है?', 'जी, सुन रहा हूँ — कैसे मदद करूँ?', 'नमस्ते, मैं तैयार हूँ।'],
    praise: ['सुनकर अच्छा लगा!', 'बहुत बढ़िया, आगे क्या करें?', 'खुशी हुई कि काम आसानी से हो गया।'],
    thanks: ['कोई बात नहीं!', 'आपका स्वागत है।', 'कभी भी बताइए।'],
    other: ['जी बताइए, क्या मदद करूँ?', 'मैं यहीं हूँ, कहिए क्या करना है।'],
  },
};

export function pickOfflineChatFallback(
  userText: string,
  lang: ReplyLanguage,
  history: ReplyHistory,
): string {
  const lower = userText.toLowerCase();
  const bucket: 'greeting' | 'praise' | 'thanks' | 'other' =
    /^(hi|hello|hey|namaste|namaskar|good\s+(morning|afternoon|evening)|नमस्ते|हैलो)/i.test(lower)
      ? 'greeting'
      : /^(amazing|awesome|nice|great|cool|good job|bahut achha|badhiya|बढ़िया|बहुत अच्छा)/i.test(lower)
        ? 'praise'
        : /^(thanks|thank you|shukriya|dhanyawad|धन्यवाद|शुक्रिया)/i.test(lower)
          ? 'thanks'
          : 'other';
  return history.pickNonRepeating(OFFLINE_CHAT_FALLBACKS[lang][bucket]);
}

/**
 * Generates a fresh, persona-grounded, mood-aware conversational reply using live model routing,
 * avoiding repeated openings/jokes. Falls back cleanly to non-repeating offline bank if unreachable.
 */
export async function generateGroundedChatReply(params: {
  userText: string;
  language: ReplyLanguage;
  router?: ProviderRouter;
  history: ReplyHistory;
  recentTurns?: ConversationTurn[];
  signal?: AbortSignal;
}): Promise<string> {
  const mood = detectUserMood(params.userText);
  const humorNote = allowsHumor(mood)
    ? 'Light warmth or a tiny witty line is okay if it fits naturally.'
    : 'STRICTLY NO jokes, puns, or banter — be calm, empathetic, and direct.';
  const avoidList = params.history.getRecentOpenings().slice(-4);
  const avoidNote =
    avoidList.length > 0 ? `Avoid starting your reply with: ${avoidList.map((o) => `"${o}"`).join(', ')}.` : '';
  const langRule =
    params.language === 'hi'
      ? 'Reply in natural Hindi (Devanagari script).'
      : params.language === 'hinglish'
        ? 'Reply in natural Hinglish using Roman script only.'
        : 'Reply in clear natural English.';

  if (params.router) {
    try {
      const turnMsgs = (params.recentTurns ?? []).slice(-10).map((t) => ({
        role: t.role as 'user' | 'assistant',
        content: t.text,
      }));
      const res = await params.router.chat('text', {
        messages: [
          {
            role: 'system',
            content: `${loadPersonaPrompt()}\n\n${langRule}\nMood: ${mood}. ${humorNote}\n${avoidNote}\nKeep it natural and concise (1-3 sentences).`,
          },
          ...turnMsgs,
          { role: 'user', content: params.userText },
        ],
        maxTokens: 160,
        temperature: allowsHumor(mood) ? 0.75 : 0.35,
        signal: params.signal,
      });
      const cleaned = presentUserMessage(res.text.trim(), { language: params.language, phase: 'done' });
      if (cleaned && !params.history.isRepeated(cleaned)) {
        params.history.record(cleaned);
        return cleaned;
      }
      if (cleaned) {
        params.history.record(cleaned);
        return cleaned;
      }
    } catch {
      // Fall through cleanly to offline non-repeating bank
    }
  }
  return pickOfflineChatFallback(params.userText, params.language, params.history);
}
