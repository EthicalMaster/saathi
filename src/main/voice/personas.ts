import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeTextForSpeech } from './indianVoice';

export type VoicePersonaId = 'saathi-pro' | 'saathi-warm' | 'saathi-crisp';
export type SpeechLang = 'hi' | 'hinglish' | 'en';

export interface VoicePersona {
  id: VoicePersonaId;
  label: string;
  description: string;
  geminiVoice: string;
  rate: number;
  pitch: number;
  osFallbackHi: string[];
  osFallbackEnIn: string[];
  styleByLang: Record<SpeechLang, string>;
}

export const VOICE_PERSONAS: Record<VoicePersonaId, VoicePersona> = {
  'saathi-pro': {
    id: 'saathi-pro',
    label: 'Saathi Pro',
    description: 'Calm, confident, composed assistant (male)',
    geminiVoice: 'Charon',
    rate: 1.0,
    pitch: 0.96,
    osFallbackHi: ['Hemant', 'Ravi', 'Kalpana'],
    osFallbackEnIn: ['Ravi', 'Heera'],
    styleByLang: {
      hi: 'Speak calmly, warmly, and confidently like a polished Indian executive assistant in natural spoken Hindi.',
      hinglish: 'Speak naturally in urban Indian Hinglish with a calm, confident, friendly tone and authentic Indian English pronunciation.',
      en: 'Speak in clear, composed, calm Indian English like a trusted professional assistant.',
    },
  },
  'saathi-warm': {
    id: 'saathi-warm',
    label: 'Saathi Warm',
    description: 'Warm, approachable, natural assistant (female)',
    geminiVoice: 'Kore',
    rate: 1.0,
    pitch: 1.02,
    osFallbackHi: ['Kalpana', 'Hemant'],
    osFallbackEnIn: ['Heera', 'Ravi'],
    styleByLang: {
      hi: 'Speak gently, clearly, and warmly in natural conversational Hindi with an approachable Indian tone.',
      hinglish: 'Speak naturally and warmly in everyday Indian Hinglish with smooth bilingual cadence.',
      en: 'Speak in warm, clear, natural Indian English with soft conversational pacing.',
    },
  },
  'saathi-crisp': {
    id: 'saathi-crisp',
    label: 'Saathi Crisp',
    description: 'Brisk, neutral, concise delivery',
    geminiVoice: 'Puck',
    rate: 1.08,
    pitch: 1.0,
    osFallbackHi: ['Hemant', 'Kalpana'],
    osFallbackEnIn: ['Ravi', 'Heera'],
    styleByLang: {
      hi: 'Speak briskly, clearly, and neutrally in concise modern Hindi.',
      hinglish: 'Speak briskly and crisply in natural Indian Hinglish with zero filler.',
      en: 'Speak briskly and clearly in crisp neutral Indian English.',
    },
  },
};

export const CANNED_ACKS: Record<SpeechLang, string[]> = {
  hi: ['ठीक है।', 'एक सेकंड।', 'हो गया।'],
  hinglish: ['Theek hai.', 'Ek second.', 'Ho gaya.'],
  en: ['Got it.', 'One second.', 'Done.'],
};

const HINGLISH_HINT_RE =
  /\b(kholo|band|karo|likho|banao|badhao|kam|chalao|dikhao|isko|usme|wapas|pehle|wala|mera|meri|mere|mein|aur|kya|hai|nahi|ruko|chup|seekho|ho\s+gaya|theek|ek\s+second|samjhao|bhejo|padho|dhundo|karna|kar\s+do|batao|rakh|hatao|awaz|gaana|bajao|chalu|aap|aaj|kal|liye|bahut|thoda)\b/i;

export function detectSpeechLanguage(text: string, fallback: SpeechLang = 'en'): SpeechLang {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (HINGLISH_HINT_RE.test(text)) return 'hinglish';
  if (/[A-Za-z]/.test(text)) return 'en';
  return fallback;
}

/**
 * Shape text for calm, natural spoken delivery:
 * - max 2 concise sentences unless full output requested
 * - strips URLs, file paths, markdown syntax, emojis, symbols
 * - normalizes rupees, numbers, dates, and common abbreviations
 */
export function shapeTextForSpeech(raw: string, maxSentences = 2): string {
  const cleaned = normalizeTextForSpeech(
    raw
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/[A-Za-z]:\\[^\s,;]+/g, 'file')
      .replace(/\/[\w.-]+\/[\w./-]+/g, 'file')
      .replace(/[*_#>|~]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  if (!cleaned) return '';
  const sentences = cleaned.split(/(?<=[.!?।])\s+/).filter(Boolean);
  return sentences.slice(0, maxSentences).join(' ');
}

export function buildGeminiTtsPrompt(text: string, persona: VoicePersona, lang: SpeechLang): string {
  const shaped = shapeTextForSpeech(text, 3);
  return `[Voice instruction: ${persona.styleByLang[lang]} Read only the text below naturally.]\n${shaped}`;
}

/**
 * Disk-backed WAV cache so cached acknowledgements and repeated replies play instantly
 * with zero API latency or quota spend.
 */
export class TtsDiskCache {
  private readonly dir: string;

  constructor(baseDir: string) {
    this.dir = path.join(baseDir, 'tts-cache');
  }

  private keyPath(personaId: string, voice: string, lang: SpeechLang, text: string): string {
    const hash = crypto
      .createHash('sha256')
      .update(`${personaId}|${voice}|${lang}|${text.trim().toLowerCase()}`)
      .digest('hex')
      .slice(0, 24);
    return path.join(this.dir, `${hash}.wav`);
  }

  get(personaId: string, voice: string, lang: SpeechLang, text: string): Buffer | null {
    const p = this.keyPath(personaId, voice, lang, text);
    try {
      if (fs.existsSync(p)) {
        const buf = fs.readFileSync(p);
        if (buf.length > 44) return buf;
      }
    } catch {
      return null;
    }
    return null;
  }

  set(personaId: string, voice: string, lang: SpeechLang, text: string, wav: Buffer): string {
    fs.mkdirSync(this.dir, { recursive: true });
    const p = this.keyPath(personaId, voice, lang, text);
    fs.writeFileSync(p, wav);
    return p;
  }
}
