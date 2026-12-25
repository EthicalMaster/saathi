export interface SttContextInput {
  brandName?: string;
  installedApps?: string[];
  openWindows?: string[];
  siteNames?: string[];
  recentCommands?: string[];
}

export interface WordRepair {
  from: string;
  to: string;
  distance: number;
}

export interface ContextRepairResult {
  text: string;
  changed: boolean;
  repairs: WordRepair[];
}

export type ConfidenceLevel = 'high' | 'medium' | 'low';

const DEFAULT_CORE_VOCAB = [
  'notepad',
  'calculator',
  'chrome',
  'edge',
  'firefox',
  'vscode',
  'youtube',
  'gmail',
  'google',
  'drive',
  'docs',
  'whatsapp',
  'spotify',
  'linkedin',
  'github',
  'amazon',
  'flipkart',
  'irctc',
  'digilocker',
  'passport',
  'dashboard',
  'settings',
  'volume',
  'scroll',
  'screenshot',
  'idle',
];

/**
 * Compact STT vocabulary prompt hint (<= 220 chars) fed to Whisper `prompt` parameter
 * so app names, open windows, sites, recent commands, and the assistant name decode accurately.
 */
export function buildSttVocabularyPrompt(ctx: SttContextInput): string {
  const seen = new Set<string>();
  const terms: string[] = [];
  const push = (raw: string | undefined) => {
    const clean = (raw ?? '').replace(/[^\p{L}\p{N} .+-]/gu, '').trim();
    if (!clean || clean.length < 2 || clean.length > 26) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    terms.push(clean);
  };

  push(ctx.brandName ?? 'Zyp');
  for (const w of ctx.openWindows ?? []) push(w.split(' - ').pop());
  for (const a of ctx.installedApps ?? []) push(a);
  for (const s of ctx.siteNames ?? []) push(s);
  for (const r of (ctx.recentCommands ?? []).slice(0, 4)) {
    for (const tok of r.split(/\s+/)) {
      if (tok.length >= 4 && /^[A-Za-z]+$/.test(tok)) push(tok);
    }
  }
  for (const d of DEFAULT_CORE_VOCAB) push(d);

  const out: string[] = [];
  let len = 0;
  for (const t of terms) {
    if (len + t.length + 2 > 210) break;
    out.push(t);
    len += t.length + 2;
  }
  return out.join(', ');
}

/**
 * Damerau-Levenshtein distance (counts transpositions like "youtueb" -> "youtube" as distance 1).
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2]![j - 2]! + 1);
      }
      dp[i]![j] = val;
    }
  }
  return dp[m]![n]!;
}

/**
 * General context-aware near-miss repair against known apps, open windows, sites, and brand name.
 * Never replaces short English/Hinglish stop words and only repairs unambiguous single-word matches.
 */
export function repairTranscriptWithContext(
  rawText: string,
  ctx: SttContextInput = {},
): ContextRepairResult {
  const trimmed = rawText.trim();
  if (!trimmed) return { text: trimmed, changed: false, repairs: [] };

  const vocabSet = new Set<string>(DEFAULT_CORE_VOCAB);
  const brand = (ctx.brandName ?? 'zyp').toLowerCase();
  vocabSet.add(brand);
  for (const a of ctx.installedApps ?? []) {
    const k = a.toLowerCase().trim();
    if (/^[a-z0-9]{4,}$/.test(k)) vocabSet.add(k);
  }
  for (const s of ctx.siteNames ?? []) {
    const k = s.toLowerCase().trim();
    if (/^[a-z0-9]{4,}$/.test(k)) vocabSet.add(k);
  }
  for (const w of ctx.openWindows ?? []) {
    for (const part of w.split(/[\s\-|]+/)) {
      const k = part.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (k.length >= 5) vocabSet.add(k);
    }
  }
  const vocab = [...vocabSet];

  // Skip common valid words that happen to be close to app names
  const PROTECTED_WORDS = new Set([
    'open',
    'close',
    'from',
    'this',
    'that',
    'with',
    'what',
    'when',
    'where',
    'note',
    'notes',
    'code',
    'time',
    'done',
    'back',
    'next',
    'left',
    'right',
    'home',
    'page',
    'site',
    'file',
    'text',
    'name',
    'mail',
    'play',
    'stop',
    'mute',
    'chat',
    'good',
    'nice',
    'save',
    'help',
    'karo',
    'kholo',
    'band',
    'banao',
    'likho',
    'nahi',
    'haan',
    'theek',
    'accha',
    'achha',
    'mera',
    'meri',
    'mere',
    'wale',
    'wala',
    'isme',
    'usme',
    'wahi',
    'phir',
    'batao',
    'dikhao',
    'chalao',
    'roko',
  ]);

  const repairs: WordRepair[] = [];
  const words = trimmed.split(/\s+/);
  const out = words.map((token) => {
    const m = token.match(/^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/);
    if (!m) return token;
    const [, lead, word, trail] = m;
    const lower = word!.toLowerCase();
    if (vocabSet.has(lower) || PROTECTED_WORDS.has(lower)) return token;
    // Accept common wake mishearings ("zip"/"jip" -> brand name "zyp")
    if ((lower === 'zip' || lower === 'jip' || lower === 'syp') && brand === 'zyp') {
      repairs.push({ from: word!, to: ctx.brandName ?? 'Zyp', distance: 1 });
      return `${lead}${ctx.brandName ?? 'Zyp'}${trail}`;
    }
    if (lower.length < 5) return token;
    const maxDist = lower.length >= 7 ? 2 : 1;
    let best: string | null = null;
    let bestDist = maxDist + 1;
    let tie = false;
    for (const candidate of vocab) {
      if (Math.abs(candidate.length - lower.length) > maxDist) continue;
      if (candidate[0] !== lower[0] && lower.length < 7) continue;
      const dist = damerauLevenshtein(lower, candidate);
      if (dist > 0 && dist <= maxDist) {
        if (dist < bestDist) {
          best = candidate;
          bestDist = dist;
          tie = false;
        } else if (dist === bestDist) {
          tie = true;
        }
      }
    }
    if (best && !tie) {
      repairs.push({ from: word!, to: best, distance: bestDist });
      return `${lead}${best}${trail}`;
    }
    return token;
  });

  return {
    text: out.join(' '),
    changed: repairs.length > 0,
    repairs,
  };
}

export function assessTranscriptConfidence(meta: {
  noSpeechProb?: number;
  avgLogProb?: number;
  repairs?: WordRepair[];
}): ConfidenceLevel {
  if (meta.noSpeechProb !== undefined && meta.noSpeechProb > 0.35) return 'low';
  if (meta.avgLogProb !== undefined && meta.avgLogProb < -0.65) return 'low';
  if ((meta.repairs?.length ?? 0) >= 2) return 'low';
  if ((meta.repairs?.length ?? 0) === 1) return 'medium';
  if (meta.avgLogProb !== undefined && meta.avgLogProb < -0.45) return 'medium';
  return 'high';
}

export function isImpactfulActionText(text: string): boolean {
  return /\b(close|quit|kill|force\s+close|delete|remove|send|submit|pay|book|install|download|lock|sleep|shutdown|restart|format|band|hatao|bhejo|बंद|हटाओ|भेजो|डिलीट)\b/i.test(
    text,
  );
}

export function buildClarifyQuestion(
  suggestedText: string,
  lang: 'en' | 'hi' | 'hinglish',
): string {
  if (lang === 'hi') return `क्या आपका मतलब "${suggestedText}" था?`;
  if (lang === 'en') return `Did you mean "${suggestedText}"?`;
  return `Matlab "${suggestedText}"?`;
}

export function isAffirmativeReply(text: string): boolean {
  return /^(?:yes|yeah|yep|yup|sure|correct|right|haan|ha|han|ji|bilkul|sahi|ok|okay|theek\s+hai|हाँ|हां|जी|बिल्कुल|सही|ठीक\s+है)[!., ]*$/i.test(
    text.trim(),
  );
}

export function isNegativeReply(text: string): boolean {
  return /^(?:no|nope|nah|cancel|wrong|nahi|nahin|na|galat|mat\s+karo|नहीं|नही|गलत|मत\s+करो)[!., ]*$/i.test(
    text.trim(),
  );
}
