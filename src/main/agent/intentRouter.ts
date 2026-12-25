import { z } from 'zod';
import { ToolCallInputSchema, type ToolCallInput } from '../../shared/schemas';
import type { ProviderRouter } from '../providers/router';

export interface IntentMatch {
  kind?: 'tool' | 'chat';
  intentName: string;
  tool: ToolCallInput;
  reply?: string;
  source: 'rules' | 'llm';
  providerId?: string;
  modelId?: string;
}

const WAKE_PREFIX_RE =
  /^(?:(?:hey|ok|okay|hi|hello|yo)\s+)?(?:zyp|zip|jip|syp|ज़िप|जिप)(?:[,:.\s-]+|$)|^(?:ओके|हे|हैलो)\s+(?:ज़िप|जिप)(?:[,:.\s-]+|$)/i;

const MULTI_STEP_UI_PATTERN =
  /\b(and\s+(?:type|write|click|press|scroll|drag|calculate|compute|multiply|add|subtract|divide|fill|select|submit|log\s*in|sign\s*in|open\s+login)|aur\s+(?:likho|click|dabao|scroll|guna|jod|ghata|bhaag|bharo|submit|login)|(?:or|aur|and)\s+(?:login|sign\s*in|submit|click)|(?:jakar|ja\s+kar|karke)\s+.+\s+(?:click|login|sign\s*in|open|karo|bharo|download|install)|and\s+then|phir\s+(?:click|open|type|press|login)|क्लिक|लॉगिन|डाउनलोड|इंस्टॉल)\b/i;

const CLOSE_VERB_HINT_RE =
  /(?:^|\s)(?:close|quit|exit|band|ban\s+kar(?:o|\s+do)?|बंद|बन्द|बन\s+कर(?:ो|\s+दो)?|हटाओ|क्लोज़?)(?:\s|$)/i;

const WEBSITE_CUE_RE =
  /\b(website|official\s+website|official\s+site|webpage|web\s+page|portal|homepage|site)\b|वेबसाइट|पोर्टल/i;

const NON_APP_VERB_RE =
  /\b(install|download|uninstall|update|fix|debug|build|create|make|write|explain|compare|summarize|summarise|check|find|buy|book|order|why|how|what|who|when|where|kaise|kya|kyun|kab)\b/i;

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const HINGLISH_RE = /\b(kya|hai|ho|shukriya|dhanyawad|badhiya|achha|accha|theek|thik|kaise|haal|zyp)\b/i;

/**
 * Strip wake phrase prefix ("Okay Zyp, ...") and trailing sentence punctuation (preserving inner URL dots).
 */
export function normalizeCommandForRouting(rawCommand: string): string {
  let cmd = rawCommand.trim();
  while (WAKE_PREFIX_RE.test(cmd)) {
    const stripped = cmd.replace(WAKE_PREFIX_RE, '').trim();
    if (stripped === cmd) break;
    cmd = stripped;
  }
  cmd = cmd.replace(/[।!?]+$/g, '').trim();
  // Strip single trailing period only when it's sentence punctuation (not part of domain/extension)
  if (cmd.endsWith('.') && !/\.[a-z]{2,4}$/i.test(cmd)) {
    cmd = cmd.replace(/\.+$/g, '').trim();
  }
  return cmd.replace(/\s+/g, ' ').trim();
}

function cleanWebsiteQuery(raw: string): string {
  return raw
    .replace(/\b(?:the|my|ki|ka|ke|ko|me|mein|par|pe|open|kholo|khol\s+do|visit|go\s+to)\b/gi, ' ')
    .replace(/^website\s+(?=.+\bwebsite\b)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTimerDurationSeconds(text: string): number | null {
  const match = text.match(/(\d+)\s*(hours?|hrs?|ghante?|minutes?|mins?|minute|seconds?|secs?|second)/i);
  if (!match) return null;
  const value = Number.parseInt(match[1] ?? '0', 10);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = (match[2] ?? '').toLowerCase();
  if (unit.startsWith('h') || unit.startsWith('g')) return value * 3600;
  if (unit.startsWith('m')) return value * 60;
  return value;
}

function cleanTarget(raw: string): string {
  return raw
    .trim()
    .replace(/\b(please|app|window|application|ko|the|my|mera|meri|ye|is)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function chatReply(text: string, langHintSource: string): IntentMatch {
  return {
    kind: 'chat',
    intentName: 'chat',
    tool: { name: 'finish', args: { summary: text, success: true } },
    reply: text,
    source: 'rules',
    providerId: 'intent-router',
    modelId: DEVANAGARI_RE.test(langHintSource) ? 'rules-hi' : HINGLISH_RE.test(langHintSource) ? 'rules-hinglish' : 'rules-en',
  };
}

function matchChatIntent(cmd: string, original: string): IntentMatch | null {
  const lower = cmd.toLowerCase();
  const isHi = DEVANAGARI_RE.test(original);
  const isHinglish = HINGLISH_RE.test(original);

  if (/^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening|night)|namaste|namaskar|hola|नमस्ते|नमस्कार|हैलो|हेलो)$/i.test(lower)) {
    return chatReply(
      isHi
        ? 'नमस्ते! बताइए, मैं क्या मदद करूँ?'
        : isHinglish
          ? 'Namaste! Bataiye, kya madad karoon?'
          : 'Hi! How can I help?',
      original,
    );
  }
  if (/^(?:amazing|awesome|nice|great|cool|good\s+job|well\s+done|perfect|superb|fantastic|brilliant|love\s+it|very\s+good|bahut\s+achha|badhiya|shabaash|mast|बहुत\s+अच्छा|बढ़िया|शाबाश|कमाल)$/i.test(lower)) {
    return chatReply(
      isHi
        ? 'धन्यवाद! और कुछ मदद चाहिए तो बताइए।'
        : isHinglish
          ? 'Shukriya! Aur kuch kaam ho to bataiye.'
          : 'Glad to help! Let me know if you need anything else.',
      original,
    );
  }
  if (/^(?:thanks|thank\s+you(?:\s+so\s+much|\s+very\s+much)?|ty|shukriya|dhanyawad|धन्यवाद|शुक्रिया|थैंक्स)$/i.test(lower)) {
    return chatReply(
      isHi
        ? 'आपका स्वागत है!'
        : isHinglish
          ? 'Koi baat nahi!'
          : "You're welcome!",
      original,
    );
  }
  if (/^(?:how\s+are\s+you|kaise\s+ho|kya\s+haal\s+hai|आप\s+कैसे\s+हैं|कैसे\s+हो)$/i.test(lower)) {
    return chatReply(
      isHi
        ? 'मैं बिल्कुल ठीक हूँ! आपके लिए क्या करूँ?'
        : isHinglish
          ? 'Main theek hoon! Aapke liye kya karoon?'
          : "I'm ready to help! What would you like to do?",
      original,
    );
  }
  if (/^(?:who\s+are\s+you|tum\s+kaun\s+ho|aap\s+kaun\s+hain|तुम\s+कौन\s+हो|आप\s+कौन\s+हैं)$/i.test(lower)) {
    return chatReply(
      isHi
        ? 'मैं ज़िप हूँ, आपका डेस्कटॉप और वॉइस सहायक।'
        : isHinglish
          ? 'Main Zyp hoon, aapka voice desktop assistant.'
          : "I'm Zyp, your voice desktop assistant.",
      original,
    );
  }
  return null;
}

/**
 * Rule-based fast-path intent classifier supporting English, Hindi (Devanagari), and Hinglish.
 * Returns null for unknown or multi-step UI-interactive tasks so they fall through cleanly.
 */
export function matchRuleIntent(rawCommand: string): IntentMatch | null {
  const cmd = normalizeCommandForRouting(rawCommand);
  if (!cmd) return null;
  const lower = cmd.toLowerCase();

  // --- Conversational greetings / praise / small-talk (zero screenshots, zero desktop actions) ---
  const chatMatch = matchChatIntent(cmd, rawCommand);
  if (chatMatch) return chatMatch;

  // --- Safety preference acknowledgements (0 ms, 0 tokens, never touch desktop) ---
  if (/^(?:always\s+ask\s+before|never\s+(?:send|delete|pay|buy|book|submit)|hamesha\s+pooch(?:na|o)\s+pehle)/i.test(lower)) {
    const hi = HINGLISH_RE.test(lower) || DEVANAGARI_RE.test(rawCommand);
    return {
      kind: 'chat',
      intentName: 'safety_rule_ack',
      tool: { name: 'finish', args: { summary: 'Already enforced — I always ask before sending messages, paying, booking, submitting, or deleting.', success: true } },
      reply: hi
        ? 'Bilkul — message bhejne, payment, booking, submit ya delete se pehle main hamesha poochunga.'
        : 'Already enforced — I always ask before sending messages, paying, booking, submitting, or deleting.',
      source: 'rules',
    };
  }

  // --- Self-app UI intents (never launch external OS app "dashboard") ---
  if (/^(?:open\s+(?:zyp\s+)?dashboard|show\s+(?:zyp\s+)?dashboard|zyp\s+dashboard|dashboard\s+kholo|dashboard\s+dikhao|डैशबोर्ड\s+खोलो)$/i.test(lower)) {
    return {
      kind: 'tool',
      intentName: 'open_zyp_dashboard',
      tool: { name: 'finish', args: { summary: 'Opening Zyp Dashboard.', success: true } },
      source: 'rules',
    };
  }
  if (/^(?:hide\s+(?:the\s+)?(?:floating\s+)?(?:bar|widget|orb)|bar\s+chhupao|widget\s+band\s+karo)$/i.test(lower)) {
    return {
      kind: 'tool',
      intentName: 'hide_zyp_bar',
      tool: { name: 'finish', args: { summary: 'Hiding floating bar.', success: true } },
      source: 'rules',
    };
  }

  // Never intercept multi-step typing/clicking/calculating/login tasks
  if (MULTI_STEP_UI_PATTERN.test(lower)) {
    return null;
  }

  // --- Fast Scroll (0ms, zero screenshots) ---
  const scrollUp =
    /^(?:(?:thoda|little|bit|page|zyada)\s+)?(?:scroll\s+up|up\s+scroll|upar\s+scroll(?:\s+karo)?|page\s+up|upar\s+jao|ऊपर\s+स्क्रोल(?:\s+करो)?|ऊपर\s+जाओ)(?:\s+(?:thoda|a\s+bit|a\s+little))?$/i.test(
      lower,
    );
  const scrollDown =
    /^(?:(?:thoda|little|bit|page|zyada)\s+)?(?:scroll\s+down|down\s+scroll|scroll(?:\s+karo)?|neeche\s+scroll(?:\s+karo)?|niche\s+scroll(?:\s+karo)?|page\s+down|neeche\s+jao|niche\s+jao|स्क्रोल(?:\s+करो)?|नीचे\s+स्क्रोल(?:\s+करो)?|नीचे\s+जाओ)(?:\s+(?:thoda|a\s+bit|a\s+little))?$/i.test(
      lower,
    );
  if (scrollUp || scrollDown) {
    const amount = /\b(?:page|zyada|lot|more|bahut)\b/i.test(lower)
      ? 8
      : /\b(?:thoda|little|bit|slightly)\b/i.test(lower)
        ? 3
        : 5;
    return {
      kind: 'tool',
      intentName: 'scroll',
      tool: { name: 'scroll', args: { direction: scrollUp ? 'up' : 'down', amount } },
      source: 'rules',
    };
  }

  // --- YouTube search/play (must run before generic open_app/open_url) ---
  const ytMatch =
    cmd.match(/^(?:open\s+(?:chrome|edge|browser)\s+and\s+)?(?:search|play|find)\s+(.+?)\s+on\s+youtube$/i) ??
    cmd.match(/^open\s+youtube\s+and\s+(?:search|play|find)(?:\s+for)?\s+(.+)$/i) ??
    cmd.match(/^youtube\s+(?:par|pe|mein|on)\s+(.+?)\s*(?:search|play|chalao|lagao|bajao|dikhao|dhundho)(?:\s+karo)?$/i) ??
    cmd.match(/^youtube\s+(?:kholo\s+aur\s+)(.+?)\s+(?:search|play|chalao|lagao|bajao)(?:\s+karo)?$/i) ??
    cmd.match(/^play\s+(.+?)\s+youtube$/i);
  if (ytMatch?.[1]) {
    const query = ytMatch[1].trim();
    if (query.length > 0) {
      return {
        kind: 'tool',
        intentName: 'youtube_search_play',
        tool: { name: 'youtube_search_play', args: { query } },
        source: 'rules',
      };
    }
  }

  // --- Web search (also supports "open chrome and search for X") ---
  const webMatch =
    cmd.match(/^(?:open\s+(?:chrome|edge|browser)\s+and\s+)?(?:search|google|look up)\s+(?:for\s+)?(.+?)(?:\s+on\s+(google|bing|duckduckgo))?$/i) ??
    cmd.match(/^(?:chrome|edge|browser)\s+(?:mein|me)\s+(.+?)\s+(?:search|dhundho)(?:\s+karo)?$/i) ??
    cmd.match(/^(?:google|bing|duckduckgo)\s+(?:par|pe|mein|me)\s+(.+?)\s*(?:search|dhundho)(?:\s+karo)?$/i);
  if (
    webMatch?.[1] &&
    !/\bon\s+youtube\b/i.test(cmd) &&
    !/\b(?:in|on|inside|option\s+of|of)\s+(?:whatsapp|vscode|vs\s*code|spotify|notepad|explorer|files?|folder|settings|discord|telegram|slack|outlook|gmail|drive|docs|notion|this\s+app|this\s+page)\b/i.test(cmd) &&
    !CLOSE_VERB_HINT_RE.test(lower)
  ) {
    const query = webMatch[1].trim();
    const engRaw = webMatch[2]?.toLowerCase();
    const engine: 'google' | 'bing' | 'duckduckgo' =
      engRaw === 'bing' ? 'bing' : engRaw === 'duckduckgo' ? 'duckduckgo' : 'google';
    return {
      kind: 'tool',
      intentName: 'web_search',
      tool: { name: 'web_search', args: { query, engine } },
      source: 'rules',
    };
  }

  // --- Direct URL ---
  const urlMatch = cmd.match(/^(?:open|go to|navigate to|visit)\s+(https?:\/\/\S+|[a-z0-9-]+\.(?:com|org|net|io|dev|in|gov|edu)(?:\/\S*)?)$/i);
  if (urlMatch?.[1]) {
    return {
      kind: 'tool',
      intentName: 'open_url',
      tool: { name: 'open_url', args: { url: urlMatch[1].trim() } },
      source: 'rules',
    };
  }

  // --- Timers ---
  if (/\btimer\b/i.test(lower)) {
    const sec = parseTimerDurationSeconds(lower);
    if (sec !== null) {
      return {
        kind: 'tool',
        intentName: 'set_timer',
        tool: { name: 'set_timer', args: { durationSec: sec } },
        source: 'rules',
      };
    }
  }

  // --- Screenshot ---
  if (/^(?:take\s+(?:a\s+)?screenshot|screenshot(?:\s+lo|\s+le\s+lo|\s+khicho)?|स्क्रीनशॉट\s+लो)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'screenshot', tool: { name: 'screenshot', args: {} }, source: 'rules' };
  }

  // --- Clipboard ---
  if (/^(?:read\s+clipboard|show\s+clipboard|what'?s\s+(?:in|on)\s+(?:my\s+)?clipboard|clipboard\s+(?:mein|me)\s+kya\s+hai(?:\s+batao)?)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'read_clipboard', tool: { name: 'read_clipboard', args: {} }, source: 'rules' };
  }
  const copyMatch = cmd.match(/^copy\s+(.+)$/i);
  if (copyMatch?.[1] && !/\b(this|that|it|text|selected)\b/i.test(copyMatch[1])) {
    return {
      kind: 'tool',
      intentName: 'write_clipboard',
      tool: { name: 'write_clipboard', args: { text: copyMatch[1].trim() } },
      source: 'rules',
    };
  }

  // --- Browser tab & navigation control ---
  if (/^(?:new\s+tab|open\s+(?:a\s+)?new\s+tab|naya\s+tab(?:\s+kholo)?|नया\s+टैब)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'new_tab', tool: { name: 'new_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:close\s+(?:this\s+|the\s+)?tab|(?:(?:chrome|edge|browser)\s+ka\s+)?tab\s+(?:band|ban)\s+karo|ye\s+tab\s+(?:band|ban)\s+karo|is\s+tab\s+ko\s+(?:band|ban)\s+karo|टैब\s+(?:बंद|बन्द|बन)\s+करो)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'close_tab', tool: { name: 'close_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:next\s+tab|agla\s+tab|अगला\s+टैब)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'next_tab', tool: { name: 'next_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:prev(?:ious)?\s+tab|pichh?la\s+tab|पिछला\s+टैब)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'prev_tab', tool: { name: 'prev_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:reload(?:\s+tab|\s+page)?|refresh(?:\s+tab|\s+page)?|(?:is\s+)?page\s+(?:ko\s+)?refresh\s+karo)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'reload_tab', tool: { name: 'reload_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:go\s+back|back|peeche\s+jao|wapas\s+jao)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'browser_back', tool: { name: 'browser_back', args: {} }, source: 'rules' };
  }
  if (/^(?:go\s+forward|forward|aage\s+jao)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'browser_forward', tool: { name: 'browser_forward', args: {} }, source: 'rules' };
  }
  if (/^(?:focus\s+address\s+bar|address\s+bar)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'focus_address_bar', tool: { name: 'focus_address_bar', args: {} }, source: 'rules' };
  }

  // --- Volume & Media ---
  const volSetMatch = lower.match(/(?:set\s+volume(?:\s+to)?|volume(?:\s+ko)?\s+set\s+karo|volume)\s*(\d{1,3})\s*%?/);
  if (volSetMatch?.[1] && /\d/.test(lower)) {
    const level = Math.max(0, Math.min(100, Number.parseInt(volSetMatch[1], 10)));
    return { kind: 'tool', intentName: 'volume_set', tool: { name: 'volume_set', args: { level } }, source: 'rules' };
  }
  if (/\b(?:mute|unmute|awaz\s+band|sound\s+off|sound\s+band)\b/i.test(lower)) {
    return { kind: 'tool', intentName: 'volume_mute', tool: { name: 'volume_mute', args: {} }, source: 'rules' };
  }
  if (/\b(?:volume\s+up|increase\s+volume|louder|awaz\s+badhao|volume\s+badhao|volume\s+tez)\b/i.test(lower)) {
    return { kind: 'tool', intentName: 'volume_up', tool: { name: 'volume_up', args: { steps: 3 } }, source: 'rules' };
  }
  if (/\b(?:volume\s+down|decrease\s+volume|lower\s+volume|quieter|awaz\s+kam|volume\s+kam)\b/i.test(lower)) {
    return { kind: 'tool', intentName: 'volume_down', tool: { name: 'volume_down', args: { steps: 3 } }, source: 'rules' };
  }
  if (/^(?:play|pause|play\/pause|resume|gaana\s+roko|gaana\s+chalao|video\s+pause|pause\s+(?:music|video)|resume\s+(?:music|video))$/i.test(lower)) {
    return { kind: 'tool', intentName: 'media_control', tool: { name: 'media_control', args: { action: 'play_pause' } }, source: 'rules' };
  }
  if (/^(?:next\s+(?:song|track)|skip(?:\s+song|\s+track)?|agla\s+gaana)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'media_control', tool: { name: 'media_control', args: { action: 'next' } }, source: 'rules' };
  }
  if (/^(?:prev(?:ious)?\s+(?:song|track)|pichh?la\s+gaana)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'media_control', tool: { name: 'media_control', args: { action: 'prev' } }, source: 'rules' };
  }

  // --- Brightness ---
  const brightMatch = lower.match(/(?:brightness|roshni)\s*(?:to|set)?\s*(\d{1,3})\s*%?/);
  if (brightMatch?.[1]) {
    const level = Math.max(0, Math.min(100, Number.parseInt(brightMatch[1], 10)));
    return { kind: 'tool', intentName: 'brightness_set', tool: { name: 'brightness_set', args: { level } }, source: 'rules' };
  }

  // --- Lock / Sleep ---
  if (/^(?:lock(?:\s+(?:the\s+)?(?:screen|pc|computer|laptop))?|screen\s+lock(?:\s+karo)?|लॉक\s+करो)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'lock_screen', tool: { name: 'lock_screen', args: {} }, source: 'rules' };
  }
  if (/^(?:sleep(?:\s+(?:the\s+)?(?:pc|computer|laptop))?|(?:pc|laptop|computer)\s+sleep(?:\s+karo)?)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'sleep_pc', tool: { name: 'sleep_pc', args: {} }, source: 'rules' };
  }

  // --- Settings pages ---
  const settingsMatch =
    cmd.match(/^(?:open\s+)?(wi-?fi|bluetooth|display|sound|audio|battery|power|apps|notifications|privacy|update|windows update|network|personalization|wallpaper|default apps|storage|microphone|accessibility)\s+settings?(?:\s+kholo|\s+खोलो)?$/i) ??
    cmd.match(/^(?:open\s+settings?|settings?\s+kholo|सेटिंग्स\s+खोलो)$/i);
  if (settingsMatch) {
    const page = settingsMatch[1]?.toLowerCase() ?? 'settings';
    return { kind: 'tool', intentName: 'open_settings', tool: { name: 'open_settings', args: { page } }, source: 'rules' };
  }

  // --- Known folders ---
  const folderMatch =
    cmd.match(/^(?:open\s+)?(downloads?|documents?|docs|desktop|pictures|photos|music|videos|home)(?:\s+folder)?(?:\s+kholo|\s+खोलो)?$/i);
  if (folderMatch?.[1]) {
    return { kind: 'tool', intentName: 'open_folder', tool: { name: 'open_folder', args: { target: folderMatch[1].toLowerCase() } }, source: 'rules' };
  }

  // --- Window & App Management ---
  if (/^(?:show\s+desktop|desktop\s+dikhao|minimize\s+all|sab\s+kuch\s+minimize(?:\s+karo)?)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'show_desktop', tool: { name: 'show_desktop', args: {} }, source: 'rules' };
  }
  if (/^(?:list\s+(?:open\s+)?windows|open\s+windows|kaunse\s+window\s+khule\s+hain)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'list_windows', tool: { name: 'list_windows', args: {} }, source: 'rules' };
  }
  if (/^(?:list\s+(?:running\s+)?apps|running\s+apps|kaunse\s+app\s+chal\s+rahe\s+hain)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'list_running_apps', tool: { name: 'list_running_apps', args: {} }, source: 'rules' };
  }
  if (/^(?:switch\s+window|next\s+window|alt\s*tab|window\s+badlo)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'switch_window', tool: { name: 'switch_window', args: { direction: 'next' } }, source: 'rules' };
  }

  const snapMatch = cmd.match(/^snap(?:\s+(.+?))?\s+(?:to\s+)?(left|right)$/i);
  if (snapMatch?.[2]) {
    const title = snapMatch[1] ? cleanTarget(snapMatch[1]) : undefined;
    return {
      kind: 'tool',
      intentName: 'snap_window',
      tool: {
        name: 'snap_window',
        args: { side: snapMatch[2].toLowerCase() as 'left' | 'right', ...(title ? { title } : {}) },
      },
      source: 'rules',
    };
  }

  const forceCloseMatch =
    cmd.match(/^force\s+(?:close|kill|quit)\s+(.+)$/i) ??
    cmd.match(/^kill\s+(?:process\s+)?(.+)$/i);
  if (forceCloseMatch?.[1]) {
    return {
      kind: 'tool',
      intentName: 'force_close',
      tool: { name: 'force_close', args: { name: cleanTarget(forceCloseMatch[1]) } },
      source: 'rules',
    };
  }

  // Close verbs include Whisper Hindi homophones like "बन करो" / "बन्द करो" / "ban karo"
  const closeMatch =
    cmd.match(/^(?:close|quit|exit|band\s+karo|ban\s+karo|band\s+kar\s+do|ban\s+kar\s+do|बंद\s+करो|बन्द\s+करो|बन\s+करो|क्लोज़?\s+करो)\s+(.+)$/i) ??
    cmd.match(/^(.+?)\s+(?:band\s+karo|band\s+kar\s+do|band\s+kar|ban\s+karo|ban\s+kar\s+do|बंद\s+करो|बन्द\s+करो|बन\s+करो|बंद\s+कर\s+दो|बंद\s+कर|बन्द\s+कर|क्लोज़?\s+करो)$/i);
  if (closeMatch?.[1]) {
    const target = cleanTarget(closeMatch[1]);
    if (!target || /^(?:this|it|current|active)$/i.test(target)) {
      return { kind: 'tool', intentName: 'close_window', tool: { name: 'close_window', args: {} }, source: 'rules' };
    }
    return { kind: 'tool', intentName: 'close_app', tool: { name: 'close_app', args: { name: target } }, source: 'rules' };
  }
  if (/^(?:close|close\s+window|band\s+karo|ban\s+karo|बंद\s+करो|बन्द\s+करो|बन\s+करो)$/i.test(lower)) {
    return { kind: 'tool', intentName: 'close_window', tool: { name: 'close_window', args: {} }, source: 'rules' };
  }

  const minMatch =
    cmd.match(/^minimize(?:\s+(.+))?$/i) ??
    cmd.match(/^(.+?)\s+(?:minimize\s+karo|chhota\s+karo)$/i);
  if (minMatch) {
    const title = minMatch[1] ? cleanTarget(minMatch[1]) : undefined;
    return {
      kind: 'tool',
      intentName: 'minimize_window',
      tool: { name: 'minimize_window', args: title && !/^(?:this|it|active)$/i.test(title) ? { title } : {} },
      source: 'rules',
    };
  }

  const maxMatch =
    cmd.match(/^maximize(?:\s+(.+))?$/i) ??
    cmd.match(/^(.+?)\s+(?:maximize\s+karo|bada\s+karo)$/i);
  if (maxMatch) {
    const title = maxMatch[1] ? cleanTarget(maxMatch[1]) : undefined;
    return {
      kind: 'tool',
      intentName: 'maximize_window',
      tool: { name: 'maximize_window', args: title && !/^(?:this|it|active)$/i.test(title) ? { title } : {} },
      source: 'rules',
    };
  }

  const restoreMatch = cmd.match(/^restore(?:\s+(.+))?$/i);
  if (restoreMatch) {
    const title = restoreMatch[1] ? cleanTarget(restoreMatch[1]) : undefined;
    return {
      kind: 'tool',
      intentName: 'restore_window',
      tool: { name: 'restore_window', args: title ? { title } : {} },
      source: 'rules',
    };
  }

  const focusMatch = cmd.match(/^(?:focus|switch\s+to)\s+(.+)$/i);
  if (focusMatch?.[1]) {
    return {
      kind: 'tool',
      intentName: 'focus_window',
      tool: { name: 'focus_window', args: { title: cleanTarget(focusMatch[1]) } },
      source: 'rules',
    };
  }

  // --- Website vs App open (avoid passing "IITM ki official website" to open_app!) ---
  if (!/\b(?:and|aur)\b/i.test(lower)) {
    const openMatch =
      cmd.match(/^(?:open|launch|start)\s+(.+)$/i) ??
      cmd.match(/^(.+?)\s+(?:kholo|khol\s+do|chalao|खोलो|खोल\s+दो|ओपन\s+करो|चलाओ)$/i);
    if (openMatch?.[1]) {
      const rawTarget = openMatch[1].trim();
      if (WEBSITE_CUE_RE.test(rawTarget)) {
        const query = cleanWebsiteQuery(rawTarget);
        if (query) {
          return {
            kind: 'tool',
            intentName: 'web_search',
            tool: { name: 'web_search', args: { query, engine: 'google' } },
            source: 'rules',
          };
        }
      }
      const target = cleanTarget(rawTarget);
      const wordCount = target.split(/\s+/).filter(Boolean).length;
      if (target && wordCount <= 4 && !NON_APP_VERB_RE.test(target) && !CLOSE_VERB_HINT_RE.test(lower)) {
        return {
          kind: 'tool',
          intentName: 'open_app',
          tool: { name: 'open_app', args: { name: target } },
          source: 'rules',
        };
      }
    }
  }

  return null;
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced?.[1]?.trim() ?? trimmed;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start >= 0 && end > start) return body.slice(start, end + 1);
  return body;
}

const LlmIntentResponseSchema = z.object({
  action: z.enum(['tool', 'chat', 'vision']).optional(),
  useVision: z.boolean().optional(),
  intentName: z.string().optional(),
  reply: z.string().optional(),
  tool: z
    .object({
      name: z.string(),
      args: z.record(z.unknown()).default({}),
    })
    .optional(),
});

/**
 * Cheap text-only LLM 3-way classifier fallback (`tool` | `chat` | `vision`) when rule matching returns null.
 * Never throws; returns null on any error so callers fall through safely to vision ReAct loop.
 */
export async function classifyIntentWithRouter(
  rawCommand: string,
  router: ProviderRouter,
  signal?: AbortSignal,
): Promise<IntentMatch | null> {
  const rule = matchRuleIntent(rawCommand);
  if (rule) return rule;

  const command = normalizeCommandForRouting(rawCommand);
  if (!command || MULTI_STEP_UI_PATTERN.test(command)) {
    return null;
  }

  try {
    const res = await router.chat('text', {
      messages: [
        {
          role: 'system',
          content: [
            'You are the decision router for Zyp, a Windows desktop voice assistant (English/Hindi/Hinglish).',
            'Choose ONE route and return JSON only (no markdown fences):',
            '1) Single fast tool (NO screen clicking needed): {"action":"tool","useVision":false,"intentName":"<tool>","tool":{"name":"<tool>","args":{...}}}',
            '2) Casual remark, greeting, compliment, question, or non-command (do NOT touch the desktop!): {"action":"chat","useVision":false,"intentName":"chat","reply":"<1 concise sentence in user language/script>"}',
            '3) Multi-step UI task requiring seeing the screen and clicking/typing/installing: {"action":"vision","useVision":true}',
            'Allowed fast tools: open_app, close_app, close_window, minimize_window, maximize_window, restore_window, snap_window, show_desktop, switch_window, list_windows, list_running_apps, scroll, new_tab, close_tab, next_tab, prev_tab, reload_tab, browser_back, browser_forward, focus_address_bar, web_search, youtube_search_play, volume_up, volume_down, volume_set, volume_mute, media_control, brightness_set, open_settings, open_folder, set_timer, lock_screen, sleep_pc, read_clipboard, screenshot, open_zyp_dashboard, hide_zyp_bar.',
            'Critical rules:',
            '- Close/stop verbs ("close", "quit", "band karo", "ban karo", "बंद", "बन") -> close_app/close_tab. NEVER map them to open_app or web_search.',
            '- Website requests ("X official website", "X ki website") -> web_search with a clean short query. NEVER open_app.',
            '- "open dashboard" / "zyp dashboard" -> open_zyp_dashboard. NEVER open_app.',
            '- Scroll requests ("scroll down", "स्क्रोल करो", "thoda neeche") -> scroll.',
            '- Remarks/small-talk ("Amazing.", "I am not too close.", "Good evening") -> action:"chat" (do NOT click or open anything).',
            '- Multi-step browser goals ("Google me jakar ... click karo aur login open karo") -> action:"vision".',
          ].join('\n'),
        },
        { role: 'user', content: command },
      ],
      responseFormat: 'json',
      maxTokens: 160,
      signal,
    });
    const parsedJson: unknown = JSON.parse(extractJsonObject(res.text));
    const envelope = LlmIntentResponseSchema.safeParse(parsedJson);
    if (!envelope.success) return null;

    const data = envelope.data;
    if (data.action === 'vision' || data.useVision === true) {
      return null;
    }

    if (data.action === 'chat' || data.intentName === 'chat') {
      const replyText = data.reply?.trim() || 'Got it — no desktop action needed.';
      return {
        kind: 'chat',
        intentName: 'chat',
        tool: { name: 'finish', args: { summary: replyText, success: true } },
        reply: replyText,
        source: 'llm',
        providerId: res.providerId,
        modelId: res.model,
      };
    }

    if (!data.tool) return null;

    // Handle Zyp's own UI actions cleanly even when selected by LLM
    if (data.intentName === 'open_zyp_dashboard' || data.tool.name === 'open_zyp_dashboard') {
      return {
        kind: 'tool',
        intentName: 'open_zyp_dashboard',
        tool: { name: 'finish', args: { summary: 'Opening Zyp Dashboard.', success: true } },
        source: 'llm',
        providerId: res.providerId,
        modelId: res.model,
      };
    }
    if (data.intentName === 'hide_zyp_bar' || data.tool.name === 'hide_zyp_bar') {
      return {
        kind: 'tool',
        intentName: 'hide_zyp_bar',
        tool: { name: 'finish', args: { summary: 'Hiding floating bar.', success: true } },
        source: 'llm',
        providerId: res.providerId,
        modelId: res.model,
      };
    }

    // Safety guard: never allow LLM to turn a close/stop command into open_app or web_search
    if (
      CLOSE_VERB_HINT_RE.test(command.toLowerCase()) &&
      (data.tool.name === 'web_search' || data.tool.name === 'open_app' || data.tool.name === 'open_url')
    ) {
      return null;
    }

    const validatedTool = ToolCallInputSchema.safeParse(data.tool);
    if (!validatedTool.success) {
      return null;
    }
    // Remap open_app("dashboard") to Zyp's internal dashboard window
    if (
      validatedTool.data.name === 'open_app' &&
      /^(?:zyp\s+)?dashboard$/i.test(validatedTool.data.args.name.trim())
    ) {
      return {
        kind: 'tool',
        intentName: 'open_zyp_dashboard',
        tool: { name: 'finish', args: { summary: 'Opening Zyp Dashboard.', success: true } },
        source: 'llm',
        providerId: res.providerId,
        modelId: res.model,
      };
    }
    return {
      kind: 'tool',
      intentName: data.intentName ?? validatedTool.data.name,
      tool: validatedTool.data,
      source: 'llm',
      providerId: res.providerId,
      modelId: res.model,
    };
  } catch {
    return null;
  }
}
