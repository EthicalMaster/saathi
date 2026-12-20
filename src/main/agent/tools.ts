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
