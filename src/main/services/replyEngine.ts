/**
 * Phase 4 Stage 5: No-raw-errors failure taxonomy, automatic recovery steps,
 * and zero-token calm reply bank (EN / HI / Hinglish, >=6 varied phrasings each).
 * NEVER emits stack traces, HTTP codes, JSON blobs, `Error:`, `undefined`, or `[object Object]`.
 */
export type FailureClass =
  | 'provider_failure'
  | 'quota_wait'
  | 'auth_missing'
  | 'offline'
  | 'stt_failure'
  | 'tts_failure'
  | 'app_not_found'
  | 'control_not_found'
  | 'no_effect'
  | 'permission_denied'
  | 'timeout'
  | 'unsaved_dialog'
  | 'risk_blocked'
  | 'file_error'
  | 'browser_crash'
  | 'low_confidence'
  | 'unknown';

export type ReplyLanguage = 'en' | 'hi' | 'hinglish';

export interface RecoveryPlan {
  steps: string[];
  actionLabel: string;
  actionId: 'retry' | 'switch_model' | 'open_connections' | 'report_problem' | 'cancel';
}

export const RECOVERY_BY_CLASS: Record<FailureClass, RecoveryPlan> = {
  provider_failure: {
    steps: ['Retry request', 'Switch to next fallback model', 'Use offline rules/reply bank'],
    actionLabel: 'Switch model',
    actionId: 'switch_model',
  },
  quota_wait: {
    steps: ['Pause task calmly with countdown', 'Switch to provider with spare quota', 'Auto-resume'],
    actionLabel: 'Cancel',
    actionId: 'cancel',
  },
  auth_missing: {
    steps: ['Skip unconfigured provider', 'Route to another ready provider', 'Prompt Connections'],
    actionLabel: 'Open Connections',
    actionId: 'open_connections',
  },
  offline: {
    steps: ['Use local rules & skill library', 'Fall back to Ollama if running', 'Queue web task'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  stt_failure: {
    steps: ['Fallback Groq -> Gemini audio -> OS speech', 'Prompt typed input'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  tts_failure: {
    steps: ['Fallback provider TTS -> Indian OS voice -> silent text reply'],
    actionLabel: 'Open Connections',
    actionId: 'open_connections',
  },
  app_not_found: {
    steps: ['Check Start menu aliases', 'Offer installed alternative (e.g. Edge)'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  control_not_found: {
    steps: ['Refresh UIA elements', 'Try keyboard shortcut', 'Ask user once'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  no_effect: {
    steps: ['Try alternate strategy (shortcut/UIA/wait)', 'Abort after 3 repeats'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  permission_denied: {
    steps: ['Stop safely', 'Tell user which setting to allow'],
    actionLabel: 'Report problem',
    actionId: 'report_problem',
  },
  timeout: {
    steps: ['Retry once with next faster model', 'Finish with honest summary'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  unsaved_dialog: {
    steps: ['Stop closing immediately', 'Never auto-click Don\'t Save', 'Ask user'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  risk_blocked: {
    steps: ['Block destructive/sensitive step', 'Request explicit approval'],
    actionLabel: 'Cancel',
    actionId: 'cancel',
  },
  file_error: {
    steps: ['Verify path inside approved workspace', 'Try scratch fallback'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  browser_crash: {
    steps: ['Reopen persistent Saathi profile', 'Restore last URL'],
    actionLabel: 'Retry',
    actionId: 'retry',
  },
  low_confidence: {
    steps: ['Escalate to stronger model', 'Ask one short clarifying question'],
    actionLabel: 'Switch model',
    actionId: 'switch_model',
  },
  unknown: {
    steps: ['Log raw error to Logs only', 'Offer retry and diagnostics'],
    actionLabel: 'Report problem',
    actionId: 'report_problem',
  },
};

const BANK_EN = [
  'I hit a small snag doing that. Would you like me to try again or switch models?',
  'That did not go through cleanly right now. Want me to retry with another option?',
  'Something paused on the way. Shall I try an alternate approach?',
  'I could not finish that step yet. Ready to retry whenever you are.',
  'That took a detour and stopped safely. Want me to try once more?',
  'I ran into a temporary hiccup there. Retry or open Connections to check settings?',
];

const BANK_HI = [
  'अभी यह काम पूरा नहीं हो पाया। क्या मैं दोबारा कोशिश करूँ?',
  'बीच में थोड़ी रुकावट आ गई। क्या मैं दूसरा तरीका आज़माऊँ?',
  'यह कदम अभी अटक गया है। कहें तो फिर से कोशिश करता हूँ।',
  'माफ़ कीजिए, यह अभी नहीं हो सका। क्या मैं दूसरा विकल्प खोलूँ?',
  'अभी कनेक्शन में थोड़ी दिक्कत है। थोड़ी देर बाद या अभी दोबारा आज़माऊँ?',
  'मैं यह काम सुरक्षित रूप से रोक रहा हूँ। क्या फिर से प्रयास करूँ?',
];

const BANK_HINGLISH = [
  'Abhi yeh kaam poora nahi ho paya. Kya main dobara try karun?',
  'Beech mein chhoti rukawat aa gayi. Doosra tareeka try karun?',
  'Yeh step abhi ruk gaya hai. Bolo to phir se koshish karta hoon.',
  'Thoda issue aa raha hai abhi. Retry karun ya model switch karun?',
  'Maine isse safely rok diya hai. Kya ek baar aur try karein?',
  'Abhi yeh respond nahi kar raha. Thodi der baad ya alternate app mein kholun?',
];

const SPECIFIC_OVERRIDES: Partial<Record<FailureClass, Record<ReplyLanguage, string[]>>> = {
  quota_wait: {
    en: [
      'Taking a short breather for rate limits. I will resume automatically shortly.',
      'Free quota is cooling down right now. Resuming automatically in a moment.',
      'Pausing briefly so the provider resets. You can cancel anytime.',
      'Waiting calmly for quota headroom — no action needed from you.',
      'Provider asked us to slow down briefly. Picking this back up shortly.',
      'On a quick pause for quota recovery. Almost ready to continue.',
    ],
    hi: [
      'लिमिट पूरी होने से थोड़ा रुक रहा हूँ, अपने आप फिर से शुरू करूँगा।',
      'अभी थोड़ा इंतज़ार करना होगा, कुछ ही समय में दोबारा कोशिश करूँगा।',
      'प्रोवाइडर की सीमा रीसेट होते ही काम आगे बढ़ेगा।',
      'थोड़ा ब्रेक ले रहा हूँ ताकि लिमिट ठीक हो जाए।',
      'अभी शांत रहकर इंतज़ार कर रहा हूँ, आप चाहें तो रद्द कर सकते हैं।',
      'कोटा वापस आते ही मैं इसे खुद जारी रखूँगा।',
    ],
    hinglish: [
      'Thoda wait karna padega, thodi der mein apne aap dobara try karunga.',
      'Free limit cool down ho rahi hai. Main khud resume kar dunga.',
      'Provider ne thoda slow hone ko kaha hai, jaldi hi aage badhunga.',
      'Quota reset hote hi yahin se continue karunga. Cancel bhi kar sakte ho.',
      'Abhi chhota break le raha hoon, koi error nahi hai.',
      'Limit wapas aate hi kaam resume ho jayega.',
    ],
  },
  app_not_found: {
    en: [
      'I could not find that app on this PC. Should I open an alternative like Edge?',
      'That app does not seem installed here. Want me to try another one?',
      'I looked in the Start menu and could not locate that app. Try opening a different app?',
      'That program is not available right now. Shall I open a similar tool instead?',
      'Could not spot that app on your system. Would you like to check its name?',
      'No luck finding that app locally. Want me to open it in the browser instead?',
    ],
    hi: [
      'यह ऐप इस कंप्यूटर पर नहीं मिला। क्या मैं कोई दूसरा विकल्प खोलूँ?',
      'मुझे वह ऐप नहीं दिखा। क्या आप नाम दोबारा बताएँगे या एज में खोलूँ?',
      'वह प्रोग्राम अभी उपलब्ध नहीं है। क्या मैं ब्राउज़र में खोलूँ?',
      'स्टार्ट मेन्यू में यह ऐप नहीं मिला। दूसरा विकल्प आज़माऊँ?',
      'इस सिस्टम पर यह ऐप इंस्टॉल नहीं लग रहा। कोई अन्य ऐप खोलूँ?',
      'मुझे यह ऐप नहीं मिला। क्या मिलते-जुलते ऐप से काम चलाऊँ?',
    ],
    hinglish: [
      'Yeh app is PC par nahi mila. Edge ya browser mein kholun?',
      'Mujhe woh app nahi dikha. Naam check karke dobara bolna?',
      'Woh app installed nahi lag raha. Koi alternate app kholun?',
      'Start menu mein yeh app nahi mila. Browser version khol doon?',
      'Yeh program abhi available nahi hai. Doosre tool se try karun?',
      'App nahi mila — bolo to Edge mein khol doon.',
    ],
  },
};

export function classifyRawError(raw: unknown): FailureClass {
  const msg = String(raw instanceof Error ? raw.message : raw ?? '').toLowerCase();
  if (/cost cap|spend cap/.test(msg)) return 'quota_wait';
  if (/429|529|rate limit|quota|overloaded/.test(msg)) return 'quota_wait';
  if (/401|403|api key|auth|unauthoriz/.test(msg)) return 'auth_missing';
  if (/enotfound|econnrefused|offline|network error|fetch failed/.test(msg)) return 'offline';
  if (/timeout|timed out|abort/.test(msg)) return 'timeout';
  if (/unsaved/.test(msg)) return 'unsaved_dialog';
  if (/password|blocked|denied|risk/.test(msg)) return 'risk_blocked';
  if (/permission|eacces|eperm/.test(msg)) return 'permission_denied';
  if (/not found|missing app|enoent/.test(msg)) return 'app_not_found';
  if (/microphone|audio|mic/.test(msg)) return 'stt_failure';
  if (/voice|tts|speech/.test(msg)) return 'tts_failure';
  if (/browser|playwright|target closed/.test(msg)) return 'browser_crash';
  if (/file|locked|disk/.test(msg)) return 'file_error';
  if (/500|502|503|404|malformed|schema|json/.test(msg)) return 'provider_failure';
  return 'unknown';
}

  const RAW_LEAK_PATTERNS = [
  /\bHTTP\s*[45]\d{2}\b/gi,
  /\bError:\s*/g,
  /\bTypeError\b|\bReferenceError\b|\bSyntaxError\b|\bAbortError\b/g,
  /\bundefined\b/g,
  /\[object Object\]/g,
  /\brequest aborted\b/gi,
  /\ball providers in chain\b/gi,
  /\bat\s+[A-Za-z0-9_.]+\s+\([^)]+:\d+:\d+\)/g,
  /\{[\s\S]*"[a-z_]+":[\s\S]*\}/g,
];

export function hasRawErrorLeak(text: string): boolean {
  return RAW_LEAK_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

let rotation = 0;
export function buildFriendlyReply(
  failureClass: FailureClass,
  language: ReplyLanguage = 'hinglish',
  waitSec?: number,
): { message: string; recovery: RecoveryPlan } {
  const pool =
    SPECIFIC_OVERRIDES[failureClass]?.[language] ??
    (language === 'hi' ? BANK_HI : language === 'en' ? BANK_EN : BANK_HINGLISH);
  let msg = pool[rotation++ % pool.length]!;
  if (failureClass === 'quota_wait' && waitSec !== undefined && waitSec > 0) {
    const label = waitSec >= 60 ? `${Math.ceil(waitSec / 60)} min` : `${Math.ceil(waitSec)} s`;
    msg =
      language === 'en'
        ? `Taking a short pause (${label}) for rate limits, then resuming automatically.`
        : language === 'hi'
          ? `लिमिट की वजह से लगभग ${label} रुक रहा हूँ, फिर अपने आप शुरू करूँगा।`
          : `Thoda wait karna padega, lagbhag ${label} mein dobara try karunga.`;
  }
  return { message: msg, recovery: RECOVERY_BY_CLASS[failureClass] };
}
