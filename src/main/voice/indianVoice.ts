/**
 * Phase 4 Stage 6: Natural Indian Voice Selection Policy & Speech Text Normalizer.
 * - Hindi (Devanagari) -> best hi-IN voice
 * - Hinglish (Roman Hindi) -> provider TTS (e.g. Gemini TTS) or en-IN / hi-IN (Devanagari-converted)
 * - English -> en-IN default (never silently defaults to en-GB / British!)
 * - Pre-normalizes numbers, rupee amounts, URLs, abbreviations, and emojis for natural speech.
 */
export interface VoiceCandidate {
  name: string;
  lang: string;
  isProvider?: boolean;
  isNeural?: boolean;
}

export interface VoiceSelectionResult {
  chosen?: VoiceCandidate;
  usedIndianVoice: boolean;
  convertToDevanagariForSpeech: boolean;
  hint?: string;
}

const BRITISH_PATTERN = /en[-_]gb|united kingdom|british|hazel|george|susan/i;

export function selectNaturalIndianVoice(
  language: 'hi' | 'hinglish' | 'en',
  voices: VoiceCandidate[],
): VoiceSelectionResult {
  const rank = (v: VoiceCandidate): number => {
    const l = v.lang.toLowerCase();
    const isHiIn = l.startsWith('hi-in') || l === 'hi';
    const isEnIn = l.startsWith('en-in');
    const isBritish = BRITISH_PATTERN.test(`${v.name} ${v.lang}`);
    let score = 0;
    if (v.isProvider) score += 200;
    if (v.isNeural || /natural|neural|wavenet|online|kore|heera|neerja|prabhat|swara|madhur/i.test(v.name)) {
      score += 40;
    }
    if (language === 'hi') {
      if (isHiIn) score += 120;
      else if (isEnIn) score += 50;
    } else if (language === 'hinglish') {
      if (v.isProvider) score += 150;
      if (isEnIn) score += 110;
      else if (isHiIn) score += 100;
    } else {
      if (isEnIn) score += 120;
      else if (isHiIn) score += 40;
      else if (l.startsWith('en-us')) score += 20;
    }
    // Strongly penalize silent British fallback!
    if (isBritish) score -= 200;
    return score;
  };

  if (voices.length === 0) {
    return {
      usedIndianVoice: false,
      convertToDevanagariForSpeech: false,
      hint: 'Install Hindi / English (India) voices in Windows Settings → Time & language → Speech.',
    };
  }

  const ranked = [...voices].sort((a, b) => rank(b) - rank(a));
  const best = ranked[0]!;
  const isIndian =
    best.isProvider === true ||
    /^(hi|en[-_]in)/i.test(best.lang) ||
    /india|heera|neerja|prabhat|swara|madhur|ravi/i.test(best.name);

  return {
    chosen: best,
    usedIndianVoice: isIndian,
    convertToDevanagariForSpeech:
      language === 'hinglish' && !best.isProvider && /^hi/i.test(best.lang),
    hint: isIndian
      ? undefined
      : 'No Indian voice found (avoiding British default). Add Hindi / English (India) in Windows Settings → Time & language → Speech.',
  };
}

const HINGLISH_TO_DEVANAGARI: Record<string, string> = {
  theek: 'ठीक',
  hai: 'है',
  haan: 'हाँ',
  nahi: 'नहीं',
  khol: 'खोल',
  kholo: 'खोलो',
  band: 'बंद',
  karo: 'करो',
  kar: 'कर',
  raha: 'रहा',
  hoon: 'हूँ',
  aapka: 'आपका',
  kaam: 'काम',
  ho: 'हो',
  gaya: 'गया',
  ek: 'एक',
  thoda: 'थोड़ा',
  aur: 'और',
  mein: 'में',
  se: 'से',
  ruko: 'रुको',
  chup: 'चुप',
  dhanyavaad: 'धन्यवाद',
  shukriya: 'शुक्रिया',
  namaste: 'नमस्ते',
  kal: 'कल',
  aaj: 'आज',
  baje: 'बजे',
};

/**
 * Converts common Hinglish Roman words to Devanagari when driving a hi-IN OS voice,
 * keeping English technical terms intact.
 */
export function hinglishToDevanagariSpeech(text: string): string {
  return text
    .split(/(\s+)/)
    .map((tok) => {
      const clean = tok.toLowerCase().replace(/[^a-z]/g, '');
      const mapped = HINGLISH_TO_DEVANAGARI[clean];
      if (!mapped) return tok;
      return tok.replace(/[a-zA-Z]+/, mapped);
    })
    .join('');
}

export function normalizeTextForSpeech(raw: string): string {
  let out = raw
    // Strip URLs so voices don't spell out https://...
    .replace(/https?:\/\/\S+/g, ' link ')
    // Remove emojis & pictographs
    .replace(/[\p{Extended_Pictographic}]/gu, '')
    // Convert rupee amounts: ₹2,350 or Rs. 500 -> "2350 rupees"
    .replace(/(?:₹|Rs\.?\s*)([\d,]+(?:\.\d+)?)/gi, (_m, n: string) => `${n.replace(/,/g, '')} rupees`)
    // Expand common abbreviations
    .replace(/\bmins?\b/gi, 'minutes')
    .replace(/\bsecs?\b/gi, 'seconds')
    .replace(/\bapprox\.\b/gi, 'approximately')
    .replace(/\s+/g, ' ')
    .trim();
  // Remove stray JSON braces / markdown ticks
  out = out.replace(/[`*_#]/g, '');
  return out;
}

/**
 * In-memory canned phrase audio cache (zero quota, instant playback).
 */
export class CannedSpeechCache {
  private readonly cache = new Map<string, Uint8Array>();

  get(key: string): Uint8Array | undefined {
    return this.cache.get(key.trim().toLowerCase());
  }

  set(key: string, audio: Uint8Array): void {
    this.cache.set(key.trim().toLowerCase(), audio);
    if (this.cache.size > 64) {
      const first = this.cache.keys().next().value;
      if (first !== undefined) this.cache.delete(first);
    }
  }

  size(): number {
    return this.cache.size;
  }
}
