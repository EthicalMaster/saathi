import type { ToolDefinition } from '../providers/types';

export const AGENT_TOOLS: ToolDefinition[] = [
  {
    name: 'screenshot',
    description: 'Capture the current screen to observe windows, text, and UI elements.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'click',
    description: 'Click on normalized screen coordinates (0-1000) or a named UI target.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', minimum: 0, maximum: 1000 },
        y: { type: 'number', minimum: 0, maximum: 1000 },
        target: { type: 'string' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        double: { type: 'boolean' },
      },
    },
  },
  {
    name: 'move',
    description: 'Move mouse pointer smoothly to normalized coordinates (0-1000).',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', minimum: 0, maximum: 1000 },
        y: { type: 'number', minimum: 0, maximum: 1000 },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'drag',
    description: 'Drag from (fromX, fromY) to (toX, toY) in normalized 0-1000 coordinates.',
    parameters: {
      type: 'object',
      properties: {
        fromX: { type: 'number', minimum: 0, maximum: 1000 },
        fromY: { type: 'number', minimum: 0, maximum: 1000 },
        toX: { type: 'number', minimum: 0, maximum: 1000 },
        toY: { type: 'number', minimum: 0, maximum: 1000 },
      },
      required: ['fromX', 'fromY', 'toX', 'toY'],
    },
  },
  {
    name: 'type',
    description: 'Type text into the currently focused non-password input field.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        pressEnter: { type: 'boolean' },
      },
      required: ['text'],
    },
  },
  {
    name: 'key',
    description: 'Press a keyboard shortcut combo such as "Ctrl+S", "Enter", "Escape", or "Alt+Tab".',
    parameters: {
      type: 'object',
      properties: {
        combo: { type: 'string' },
      },
      required: ['combo'],
    },
  },
  {
    name: 'scroll',
    description: 'Scroll the active window up, down, left, or right.',
    parameters: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
        amount: { type: 'integer', minimum: 1, maximum: 20 },
      },
      required: ['direction'],
    },
  },
  {
    name: 'open_app',
    description: 'Open an application by name or alias (e.g., notepad, calculator, chrome, youtube).',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'focus_window',
    description: 'Bring an open window matching the given title substring to the foreground.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'close_window',
    description:
      'Gracefully close a window using WM_CLOSE (stops and asks the user if an unsaved-changes dialog appears).',
    parameters: {
      type: 'object',
      properties: { title: { type: 'string' } },
    },
  },
  {
    name: 'close_app',
    description: 'Gracefully close an application by friendly name or process name (never force-kills).',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  },
  {
    name: 'force_close',
    description: 'Force terminate a process (ALWAYS requires explicit user confirmation).',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  },
  {
    name: 'minimize_window',
    description: 'Minimize the active window or a window matching title.',
    parameters: { type: 'object', properties: { title: { type: 'string' } } },
  },
  {
    name: 'maximize_window',
    description: 'Maximize the active window or a window matching title.',
    parameters: { type: 'object', properties: { title: { type: 'string' } } },
  },
  {
    name: 'restore_window',
    description: 'Restore a minimized/maximized window.',
    parameters: { type: 'object', properties: { title: { type: 'string' } } },
  },
  {
    name: 'snap_window',
    description: 'Snap the active or matching window to the left or right half of the screen.',
    parameters: {
      type: 'object',
      properties: {
        side: { type: 'string', enum: ['left', 'right'] },
        title: { type: 'string' },
      },
      required: ['side'],
    },
  },
  {
    name: 'show_desktop',
    description: 'Minimize all windows and show the desktop.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'switch_window',
    description: 'Switch to the next/previous window or a named window.',
    parameters: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['next', 'prev'] },
        title: { type: 'string' },
      },
    },
  },
  {
    name: 'list_running_apps',
    description: 'List currently running GUI apps grouped by process name.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'wait',
    description: 'Wait for a short duration in milliseconds for UI updates or page loads.',
    parameters: {
      type: 'object',
      properties: {
        ms: { type: 'integer', minimum: 50, maximum: 10000 },
      },
      required: ['ms'],
    },
  },
  {
    name: 'read_clipboard',
    description: 'Read text from the system clipboard.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'write_clipboard',
    description: 'Write text to the system clipboard.',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
  },
  {
    name: 'list_windows',
    description: 'List currently open desktop windows.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'open_url',
    description: 'Open an http/https URL in the default browser.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string' } },
      required: ['url'],
    },
  },
  { name: 'new_tab', description: 'Open a new tab in Edge/Chrome.', parameters: { type: 'object', properties: {} } },
  { name: 'close_tab', description: 'Close the current browser tab.', parameters: { type: 'object', properties: {} } },
  { name: 'next_tab', description: 'Switch to the next browser tab.', parameters: { type: 'object', properties: {} } },
  { name: 'prev_tab', description: 'Switch to the previous browser tab.', parameters: { type: 'object', properties: {} } },
  { name: 'reload_tab', description: 'Reload the active browser tab.', parameters: { type: 'object', properties: {} } },
  { name: 'browser_back', description: 'Navigate back in the browser.', parameters: { type: 'object', properties: {} } },
  { name: 'browser_forward', description: 'Navigate forward in the browser.', parameters: { type: 'object', properties: {} } },
  { name: 'focus_address_bar', description: 'Focus the browser address bar.', parameters: { type: 'object', properties: {} } },
  {
    name: 'web_search',
    description: 'Search the web in Google, Bing, or DuckDuckGo.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        engine: { type: 'string', enum: ['google', 'bing', 'duckduckgo'] },
      },
      required: ['query'],
    },
  },
  {
    name: 'youtube_search_play',
    description: 'Open YouTube search results for a song, video, or topic.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
  {
    name: 'volume_up',
    description: 'Increase system audio volume.',
    parameters: { type: 'object', properties: { steps: { type: 'integer', minimum: 1, maximum: 20 } } },
  },
  {
    name: 'volume_down',
    description: 'Decrease system audio volume.',
    parameters: { type: 'object', properties: { steps: { type: 'integer', minimum: 1, maximum: 20 } } },
  },
  {
    name: 'volume_set',
    description: 'Set system volume percentage (0-100).',
    parameters: { type: 'object', properties: { level: { type: 'number', minimum: 0, maximum: 100 } }, required: ['level'] },
  },
  { name: 'volume_mute', description: 'Toggle system audio mute.', parameters: { type: 'object', properties: {} } },
  {
    name: 'media_control',
    description: 'Control media playback (play_pause, next, prev, stop).',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['play_pause', 'next', 'prev', 'stop'] } }, required: ['action'] },
  },
  {
    name: 'brightness_set',
    description: 'Set display brightness percentage (0-100) if supported.',
    parameters: { type: 'object', properties: { level: { type: 'number', minimum: 0, maximum: 100 } }, required: ['level'] },
  },
  {
    name: 'open_settings',
    description: 'Open a Windows ms-settings page (wifi, bluetooth, display, sound, battery, apps, etc.).',
    parameters: { type: 'object', properties: { page: { type: 'string' } }, required: ['page'] },
  },
  {
    name: 'open_folder',
    description: 'Open a known folder (downloads, documents, desktop, pictures, music, videos, home) or path.',
    parameters: { type: 'object', properties: { target: { type: 'string' } }, required: ['target'] },
  },
  {
    name: 'set_timer',
    description: 'Set a countdown timer in seconds with an optional label.',
    parameters: { type: 'object', properties: { durationSec: { type: 'integer', minimum: 1 }, label: { type: 'string' } }, required: ['durationSec'] },
  },
  { name: 'lock_screen', description: 'Lock the Windows workstation.', parameters: { type: 'object', properties: {} } },
  { name: 'sleep_pc', description: 'Put the PC to sleep.', parameters: { type: 'object', properties: {} } },
  {
    name: 'list_files',
    description: 'List files and folders inside an approved directory (fast, no screenshots).',
    parameters: {
      type: 'object',
      properties: { dir: { type: 'string' } },
      required: ['dir'],
    },
  },
  {
    name: 'read_text_file',
    description: 'Read UTF-8 text from a file inside an approved folder (never open Notepad just to read).',
    parameters: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        maxChars: { type: 'integer', minimum: 100, maximum: 20000 },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'write_text_file',
    description: 'Write UTF-8 text directly to a file inside an approved folder (exact, no typing errors).',
    parameters: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['filePath', 'content'],
    },
  },
  {
    name: 'search_files',
    description: 'Search filenames and small text files inside an approved directory.',
    parameters: {
      type: 'object',
      properties: {
        dir: { type: 'string' },
        query: { type: 'string' },
      },
      required: ['dir', 'query'],
    },
  },
  {
    name: 'think',
    description:
      'Verify preconditions logically before acting (zero side effects). Check observed facts, IF the condition actually holds, the shortest safe path, and the fallback if false.',
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string' },
        observedFacts: { type: 'string' },
        conditionCheck: { type: 'string' },
        chosenPath: { type: 'string' },
        fallbackIfFalse: { type: 'string' },
      },
      required: ['goal', 'observedFacts', 'conditionCheck', 'chosenPath'],
    },
  },
  {
    name: 'browser_attach_or_open',
    description:
      'Attach to open Chrome/Edge over loopback CDP (127.0.0.1:9222) or open Zyp browser profile for accurate DOM control (no pixel guessing).',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['cdp_or_profile', 'cdp', 'profile'] },
        cdpUrl: { type: 'string' },
      },
    },
  },
  {
    name: 'browser_list_tabs',
    description: 'List all tabs (index, title, URL) in the attached/open browser.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'browser_switch_tab',
    description: 'Switch active browser tab by index from browser_list_tabs.',
    parameters: {
      type: 'object',
      properties: { index: { type: 'integer', minimum: 0 } },
      required: ['index'],
    },
  },
  {
    name: 'browser_read_dom',
    description: 'Read current page URL, title, and interactive DOM elements (index, role, label, password/sensitive flags).',
    parameters: {
      type: 'object',
      properties: { maxElements: { type: 'integer', minimum: 5, maximum: 60 } },
    },
  },
  {
    name: 'browser_click_dom',
    description: 'Click a verified interactive DOM element by index, text, or role. Refuses CAPTCHA/OTP/disabled/sensitive targets; confirms risky send/pay/submit/delete.',
    parameters: {
      type: 'object',
      properties: {
        index: { type: 'integer', minimum: 0 },
        text: { type: 'string' },
        role: { type: 'string' },
      },
    },
  },
  {
    name: 'browser_type_dom',
    description: 'Fill a verified non-password DOM input/searchbox by label or placeholder (hard-blocks password/OTP/card inputs).',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string' },
        text: { type: 'string' },
        pressEnter: { type: 'boolean' },
      },
      required: ['target', 'text'],
    },
  },
  {
    name: 'need_vision',
    description: 'Escalate to screenshot/vision control ONLY when direct tools, shortcuts, window list, and file tools genuinely cannot complete the task.',
    parameters: {
      type: 'object',
      properties: { reason: { type: 'string' } },
    },
  },
  {
    name: 'finish',
    description: 'Complete the task and report a concise final summary in the user language.',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        success: { type: 'boolean' },
      },
      required: ['summary', 'success'],
    },
  },
];

const VISION_ONLY_TOOLS = new Set(['screenshot', 'click', 'move', 'drag']);

/**
 * Semantic non-vision toolset for the fast Tier-1 `text+tools` harness (0 screenshots).
 */
export const TEXT_HARNESS_TOOLS: ToolDefinition[] = AGENT_TOOLS.filter(
  (t) => !VISION_ONLY_TOOLS.has(t.name),
);
