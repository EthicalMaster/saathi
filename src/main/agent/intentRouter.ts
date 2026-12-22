import { z } from 'zod';
import { ToolCallInputSchema, type ToolCallInput } from '../../shared/schemas';
import type { ProviderRouter } from '../providers/router';

export interface IntentMatch {
  intentName: string;
  tool: ToolCallInput;
  source: 'rules' | 'llm';
  providerId?: string;
  modelId?: string;
}

const MULTI_STEP_UI_PATTERN =
  /\b(and\s+(?:type|write|click|press|scroll|drag|calculate|compute|multiply|add|subtract|divide|fill|select|submit)|aur\s+(?:likho|click|dabao|scroll|guna|jod|ghata|bhaag|bharo|submit))\b/i;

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

/**
 * Rule-based fast-path intent classifier supporting English, Hindi (Devanagari), and Hinglish.
 * Returns null for unknown or multi-step UI-interactive tasks so they fall through cleanly.
 */
export function matchRuleIntent(rawCommand: string): IntentMatch | null {
  const cmd = rawCommand.trim();
  const lower = cmd.toLowerCase();

  // Never intercept multi-step typing/clicking/calculating tasks
  if (MULTI_STEP_UI_PATTERN.test(lower)) {
    return null;
  }

  // --- YouTube search/play (must run before generic open_app/open_url) ---
  const ytMatch =
    cmd.match(/^(?:open\s+(?:chrome|edge|browser)\s+and\s+)?(?:search|play|find)\s+(.+?)\s+on\s+youtube$/i) ??
    cmd.match(/^youtube\s+(?:par|pe|mein|on)\s+(.+?)\s*(?:search|play|chalao|lagao|bajao|dikhao|dhundho)(?:\s+karo)?$/i) ??
    cmd.match(/^youtube\s+(?:kholo\s+aur\s+)(.+?)\s+(?:search|play|chalao|lagao|bajao)(?:\s+karo)?$/i) ??
    cmd.match(/^play\s+(.+?)\s+youtube$/i);
  if (ytMatch?.[1]) {
    const query = ytMatch[1].trim();
    if (query.length > 0) {
      return {
        intentName: 'youtube_search_play',
        tool: { name: 'youtube_search_play', args: { query } },
        source: 'rules',
      };
    }
  }

  // --- Web search ---
  const webMatch =
    cmd.match(/^(?:search|google|look up)\s+(?:for\s+)?(.+?)(?:\s+on\s+(google|bing|duckduckgo))?$/i) ??
    cmd.match(/^(?:google|bing|duckduckgo)\s+(?:par|pe)\s+(.+?)\s*(?:search|dhundho)(?:\s+karo)?$/i);
  if (webMatch?.[1] && !/\byoutube\b/i.test(cmd)) {
    const query = webMatch[1].trim();
    const engRaw = webMatch[2]?.toLowerCase();
    const engine: 'google' | 'bing' | 'duckduckgo' =
      engRaw === 'bing' ? 'bing' : engRaw === 'duckduckgo' ? 'duckduckgo' : 'google';
    return {
      intentName: 'web_search',
      tool: { name: 'web_search', args: { query, engine } },
      source: 'rules',
    };
  }

  // --- Direct URL ---
  const urlMatch = cmd.match(/^(?:open|go to|navigate to|visit)\s+(https?:\/\/\S+|[a-z0-9-]+\.(?:com|org|net|io|dev|in|gov|edu)(?:\/\S*)?)$/i);
  if (urlMatch?.[1]) {
    return {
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
        intentName: 'set_timer',
        tool: { name: 'set_timer', args: { durationSec: sec } },
        source: 'rules',
      };
    }
  }

  // --- Screenshot ---
  if (/^(?:take\s+(?:a\s+)?screenshot|screenshot(?:\s+lo|\s+le\s+lo|\s+khicho)?|स्क्रीनशॉट\s+लो)$/i.test(lower)) {
    return { intentName: 'screenshot', tool: { name: 'screenshot', args: {} }, source: 'rules' };
  }

  // --- Clipboard ---
  if (/^(?:read\s+clipboard|show\s+clipboard|what'?s\s+(?:in|on)\s+(?:my\s+)?clipboard|clipboard\s+(?:mein|me)\s+kya\s+hai(?:\s+batao)?)$/i.test(lower)) {
    return { intentName: 'read_clipboard', tool: { name: 'read_clipboard', args: {} }, source: 'rules' };
  }
  const copyMatch = cmd.match(/^copy\s+(.+)$/i);
  if (copyMatch?.[1] && !/\b(this|that|it|text|selected)\b/i.test(copyMatch[1])) {
    return {
      intentName: 'write_clipboard',
      tool: { name: 'write_clipboard', args: { text: copyMatch[1].trim() } },
      source: 'rules',
    };
  }

  // --- Browser tab & navigation control ---
  if (/^(?:new\s+tab|open\s+(?:a\s+)?new\s+tab|naya\s+tab(?:\s+kholo)?|नया\s+टैब)$/i.test(lower)) {
    return { intentName: 'new_tab', tool: { name: 'new_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:close\s+(?:this\s+|the\s+)?tab|(?:(?:chrome|edge|browser)\s+ka\s+)?tab\s+band\s+karo|ye\s+tab\s+band\s+karo|is\s+tab\s+ko\s+band\s+karo|टैब\s+बंद\s+करो)$/i.test(lower)) {
    return { intentName: 'close_tab', tool: { name: 'close_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:next\s+tab|agla\s+tab|अगला\s+टैब)$/i.test(lower)) {
    return { intentName: 'next_tab', tool: { name: 'next_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:prev(?:ious)?\s+tab|pichh?la\s+tab|पिछला\s+टैब)$/i.test(lower)) {
    return { intentName: 'prev_tab', tool: { name: 'prev_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:reload(?:\s+tab|\s+page)?|refresh(?:\s+tab|\s+page)?|(?:is\s+)?page\s+(?:ko\s+)?refresh\s+karo)$/i.test(lower)) {
    return { intentName: 'reload_tab', tool: { name: 'reload_tab', args: {} }, source: 'rules' };
  }
  if (/^(?:go\s+back|back|peeche\s+jao|wapas\s+jao)$/i.test(lower)) {
    return { intentName: 'browser_back', tool: { name: 'browser_back', args: {} }, source: 'rules' };
  }
  if (/^(?:go\s+forward|forward|aage\s+jao)$/i.test(lower)) {
    return { intentName: 'browser_forward', tool: { name: 'browser_forward', args: {} }, source: 'rules' };
  }
  if (/^(?:focus\s+address\s+bar|address\s+bar)$/i.test(lower)) {
    return { intentName: 'focus_address_bar', tool: { name: 'focus_address_bar', args: {} }, source: 'rules' };
  }

  // --- Volume & Media ---
  const volSetMatch = lower.match(/(?:set\s+volume(?:\s+to)?|volume(?:\s+ko)?\s+set\s+karo|volume)\s*(\d{1,3})\s*%?/);
  if (volSetMatch?.[1] && /\d/.test(lower)) {
    const level = Math.max(0, Math.min(100, Number.parseInt(volSetMatch[1], 10)));
    return { intentName: 'volume_set', tool: { name: 'volume_set', args: { level } }, source: 'rules' };
  }
  if (/\b(?:mute|unmute|awaz\s+band|sound\s+off|sound\s+band)\b/i.test(lower)) {
    return { intentName: 'volume_mute', tool: { name: 'volume_mute', args: {} }, source: 'rules' };
  }
  if (/\b(?:volume\s+up|increase\s+volume|louder|awaz\s+badhao|volume\s+badhao|volume\s+tez)\b/i.test(lower)) {
    return { intentName: 'volume_up', tool: { name: 'volume_up', args: { steps: 3 } }, source: 'rules' };
  }
  if (/\b(?:volume\s+down|decrease\s+volume|lower\s+volume|quieter|awaz\s+kam|volume\s+kam)\b/i.test(lower)) {
    return { intentName: 'volume_down', tool: { name: 'volume_down', args: { steps: 3 } }, source: 'rules' };
  }
  if (/^(?:play|pause|play\/pause|resume|gaana\s+roko|gaana\s+chalao|video\s+pause|pause\s+(?:music|video)|resume\s+(?:music|video))$/i.test(lower)) {
    return { intentName: 'media_control', tool: { name: 'media_control', args: { action: 'play_pause' } }, source: 'rules' };
  }
  if (/^(?:next\s+(?:song|track)|skip(?:\s+song|\s+track)?|agla\s+gaana)$/i.test(lower)) {
    return { intentName: 'media_control', tool: { name: 'media_control', args: { action: 'next' } }, source: 'rules' };
  }
  if (/^(?:prev(?:ious)?\s+(?:song|track)|pichh?la\s+gaana)$/i.test(lower)) {
    return { intentName: 'media_control', tool: { name: 'media_control', args: { action: 'prev' } }, source: 'rules' };
  }

  // --- Brightness ---
  const brightMatch = lower.match(/(?:brightness|roshni)\s*(?:to|set)?\s*(\d{1,3})\s*%?/);
  if (brightMatch?.[1]) {
    const level = Math.max(0, Math.min(100, Number.parseInt(brightMatch[1], 10)));
    return { intentName: 'brightness_set', tool: { name: 'brightness_set', args: { level } }, source: 'rules' };
  }

  // --- Lock / Sleep ---
  if (/^(?:lock(?:\s+(?:the\s+)?(?:screen|pc|computer|laptop))?|screen\s+lock(?:\s+karo)?|लॉक\s+करो)$/i.test(lower)) {
    return { intentName: 'lock_screen', tool: { name: 'lock_screen', args: {} }, source: 'rules' };
  }
  if (/^(?:sleep(?:\s+(?:the\s+)?(?:pc|computer|laptop))?|(?:pc|laptop|computer)\s+sleep(?:\s+karo)?)$/i.test(lower)) {
    return { intentName: 'sleep_pc', tool: { name: 'sleep_pc', args: {} }, source: 'rules' };
  }

  // --- Settings pages ---
  const settingsMatch =
    cmd.match(/^(?:open\s+)?(wi-?fi|bluetooth|display|sound|audio|battery|power|apps|notifications|privacy|update|windows update|network|personalization|wallpaper|default apps|storage|microphone|accessibility)\s+settings?(?:\s+kholo)?$/i) ??
    cmd.match(/^(?:open\s+settings?|settings?\s+kholo|सेटिंग्स\s+खोलो)$/i);
  if (settingsMatch) {
    const page = settingsMatch[1]?.toLowerCase() ?? 'settings';
    return { intentName: 'open_settings', tool: { name: 'open_settings', args: { page } }, source: 'rules' };
  }

  // --- Known folders ---
  const folderMatch =
    cmd.match(/^(?:open\s+)?(downloads?|documents?|docs|desktop|pictures|photos|music|videos|home)(?:\s+folder)?(?:\s+kholo)?$/i);
  if (folderMatch?.[1]) {
    return { intentName: 'open_folder', tool: { name: 'open_folder', args: { target: folderMatch[1].toLowerCase() } }, source: 'rules' };
  }

  // --- Window & App Management ---
  if (/^(?:show\s+desktop|desktop\s+dikhao|minimize\s+all|sab\s+kuch\s+minimize(?:\s+karo)?)$/i.test(lower)) {
    return { intentName: 'show_desktop', tool: { name: 'show_desktop', args: {} }, source: 'rules' };
  }
  if (/^(?:list\s+(?:open\s+)?windows|open\s+windows|kaunse\s+window\s+khule\s+hain)$/i.test(lower)) {
    return { intentName: 'list_windows', tool: { name: 'list_windows', args: {} }, source: 'rules' };
  }
  if (/^(?:list\s+(?:running\s+)?apps|running\s+apps|kaunse\s+app\s+chal\s+rahe\s+hain)$/i.test(lower)) {
    return { intentName: 'list_running_apps', tool: { name: 'list_running_apps', args: {} }, source: 'rules' };
  }
  if (/^(?:switch\s+window|next\s+window|alt\s*tab|window\s+badlo)$/i.test(lower)) {
    return { intentName: 'switch_window', tool: { name: 'switch_window', args: { direction: 'next' } }, source: 'rules' };
  }

  const snapMatch = cmd.match(/^snap(?:\s+(.+?))?\s+(?:to\s+)?(left|right)$/i);
  if (snapMatch?.[2]) {
    const title = snapMatch[1] ? cleanTarget(snapMatch[1]) : undefined;
    return {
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
      intentName: 'force_close',
      tool: { name: 'force_close', args: { name: cleanTarget(forceCloseMatch[1]) } },
      source: 'rules',
    };
  }

  const closeMatch =
    cmd.match(/^(?:close|quit|exit|band\s+karo)\s+(.+)$/i) ??
    cmd.match(/^(.+?)\s+(?:band\s+karo|band\s+kar\s+do|बंद\s+करो)$/i);
  if (closeMatch?.[1]) {
    const target = cleanTarget(closeMatch[1]);
    if (!target || /^(?:this|it|current|active)$/i.test(target)) {
      return { intentName: 'close_window', tool: { name: 'close_window', args: {} }, source: 'rules' };
    }
    return { intentName: 'close_app', tool: { name: 'close_app', args: { name: target } }, source: 'rules' };
  }
  if (/^(?:close|close\s+window|band\s+karo|बंद\s+करो)$/i.test(lower)) {
    return { intentName: 'close_window', tool: { name: 'close_window', args: {} }, source: 'rules' };
  }

  const minMatch =
    cmd.match(/^minimize(?:\s+(.+))?$/i) ??
    cmd.match(/^(.+?)\s+(?:minimize\s+karo|chhota\s+karo)$/i);
  if (minMatch) {
    const title = minMatch[1] ? cleanTarget(minMatch[1]) : undefined;
    return {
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
      intentName: 'maximize_window',
      tool: { name: 'maximize_window', args: title && !/^(?:this|it|active)$/i.test(title) ? { title } : {} },
      source: 'rules',
    };
  }

  const restoreMatch = cmd.match(/^restore(?:\s+(.+))?$/i);
  if (restoreMatch) {
    const title = restoreMatch[1] ? cleanTarget(restoreMatch[1]) : undefined;
    return {
      intentName: 'restore_window',
      tool: { name: 'restore_window', args: title ? { title } : {} },
      source: 'rules',
    };
  }

  const focusMatch = cmd.match(/^(?:focus|switch\s+to)\s+(.+)$/i);
  if (focusMatch?.[1]) {
    return {
      intentName: 'focus_window',
      tool: { name: 'focus_window', args: { title: cleanTarget(focusMatch[1]) } },
      source: 'rules',
    };
  }

  // --- Simple Open App (runs only when single intent with no "and"/"aur") ---
  if (!/\b(?:and|aur)\b/i.test(lower)) {
    const openMatch =
      cmd.match(/^(?:open|launch|start)\s+(.+)$/i) ??
      cmd.match(/^(.+?)\s+(?:kholo|khol\s+do|chalao|खोलो)$/i);
    if (openMatch?.[1]) {
      const target = cleanTarget(openMatch[1]);
      if (target) {
        return {
          intentName: 'open_app',
          tool: { name: 'open_app', args: { name: target } },
          source: 'rules',
        };
      }
    }
  }

  return null;
}

const LlmIntentResponseSchema = z.object({
  useVision: z.boolean().default(true),
  intentName: z.string().optional(),
  tool: z
    .object({
      name: z.string(),
      args: z.record(z.unknown()).default({}),
    })
    .optional(),
});

/**
 * Optional cheap text-only LLM classifier fallback when rule matching returns null.
 * Never throws; returns null on any error so callers fall through safely to vision ReAct loop.
 */
export async function classifyIntentWithRouter(
  command: string,
  router: ProviderRouter,
  signal?: AbortSignal,
): Promise<IntentMatch | null> {
  const rule = matchRuleIntent(command);
  if (rule) return rule;

  if (MULTI_STEP_UI_PATTERN.test(command)) {
    return null;
  }

  try {
    const res = await router.chat('text', {
      messages: [
        {
          role: 'system',
          content: [
            'Classify the user desktop command (English/Hindi/Hinglish) into a single JSON object.',
            'If it maps cleanly to ONE fast tool with NO screen clicking needed, respond:',
            '{"useVision":false,"intentName":"<tool>","tool":{"name":"<tool>","args":{...}}}',
            'Allowed fast tools: open_app, close_app, close_window, minimize_window, maximize_window, restore_window, snap_window, show_desktop, switch_window, list_windows, list_running_apps, new_tab, close_tab, next_tab, prev_tab, reload_tab, browser_back, browser_forward, focus_address_bar, web_search, youtube_search_play, volume_up, volume_down, volume_set, volume_mute, media_control, brightness_set, open_settings, open_folder, set_timer, lock_screen, sleep_pc, read_clipboard, screenshot.',
            'Otherwise respond {"useVision":true}. Return JSON only.',
          ].join('\n'),
        },
        { role: 'user', content: command },
      ],
      responseFormat: 'json',
      maxTokens: 160,
      signal,
    });
    const parsedJson: unknown = JSON.parse(res.text.trim());
    const envelope = LlmIntentResponseSchema.safeParse(parsedJson);
    if (!envelope.success || envelope.data.useVision || !envelope.data.tool) {
      return null;
    }
    const validatedTool = ToolCallInputSchema.safeParse(envelope.data.tool);
    if (!validatedTool.success) {
      return null;
    }
    return {
      intentName: envelope.data.intentName ?? validatedTool.data.name,
      tool: validatedTool.data,
      source: 'llm',
      providerId: res.providerId,
      modelId: res.model,
    };
  } catch {
    return null;
  }
}
