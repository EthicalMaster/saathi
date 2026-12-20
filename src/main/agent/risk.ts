import type { SafetyConfig, ToolCallInput } from '../../shared/schemas';
import type { RiskActionClass, RiskAssessment } from '../../shared/types';
import type { FocusedFieldInfo } from '../desktop/driver';

const DELETE_PATTERN = /\b(rm\s+-rf|del\s+\/|delete|remove-item|format\s+[a-z]:|rmdir|recycle bin|empty trash)\b/i;
const SEND_PATTERN = /\b(send\s+email|send\s+message|post\s+tweet|publish|whatsapp\s+send|submit\s+order)\b/i;
const PAYMENT_PATTERN = /\b(pay\s+now|buy\s+now|checkout|purchase|transfer\s+money|confirm\s+payment|upi\s+pin|credit\s+card)\b/i;
const SHELL_PATTERN = /\b(powershell|cmd\.exe|bash|sh\s+-c|terminal|curl\s+|wget\s+|regedit|winget)\b/i;

function evaluateActionClass(
  actionClass: RiskActionClass,
  reason: string,
  safety: SafetyConfig,
): RiskAssessment {
  const whitelisted = safety.whitelistedClasses.includes(actionClass);
  const isAlwaysBlocked = actionClass === 'password_entry';
  if (isAlwaysBlocked) {
    return {
      level: 'blocked',
      actionClass,
      reason,
      requiresConfirmation: false,
      blocked: true,
    };
  }
  const requiresConfirmation =
    safety.mode === 'ask-always' ? true : !whitelisted;
  return {
    level: 'high',
    actionClass,
    reason,
    requiresConfirmation,
    blocked: false,
  };
}

export function classifyRisk(
  tool: ToolCallInput,
  safety: SafetyConfig,
  context: {
    focusedField?: FocusedFieldInfo;
    activeWindowTitle?: string;
    userCommand?: string;
  } = {},
): RiskAssessment {
  // Hard block: password fields can never be read or typed into
  if (tool.name === 'type' && context.focusedField?.isPassword) {
    return evaluateActionClass(
      'password_entry',
      'Refused to type into a password field for safety.',
      safety,
    );
  }

  // Also refuse typing sensitive commands/passwords explicitly targeting password inputs
  if (tool.name === 'click' && tool.args.target && /password|pin|cvv|otp/i.test(tool.args.target)) {
    return evaluateActionClass(
      'password_entry',
      `Target "${tool.args.target}" appears to be a sensitive credential field.`,
      safety,
    );
  }

  if (tool.name === 'sleep_pc' || tool.name === 'lock_screen') {
    return evaluateActionClass(
      'system_setting',
      tool.name === 'sleep_pc'
        ? 'Putting the PC to sleep interrupts active work.'
        : 'Locking the screen will sign you out of the active view.',
      safety,
    );
  }

  if (tool.name === 'force_close') {
    return {
      level: 'high',
      actionClass: 'force_close',
      reason: `Force-closing "${tool.args.name}" will immediately kill the process and lose unsaved work.`,
      requiresConfirmation: true,
      blocked: false,
    };
  }

  if (tool.name === 'key') {
    const combo = tool.args.combo.toLowerCase().replace(/\s+/g, '');
    if (combo === 'alt+f4' || combo === 'ctrl+w' || combo === 'cmd+q') {
      return evaluateActionClass(
        'close_unsaved',
        `Shortcut "${tool.args.combo}" may close a window with unsaved work.`,
        safety,
      );
    }
    if (combo === 'shift+delete' || combo === 'ctrl+d') {
      return evaluateActionClass(
        'delete_files',
        `Shortcut "${tool.args.combo}" may permanently delete selected items.`,
        safety,
      );
    }
  }

  if (tool.name === 'type') {
    if (DELETE_PATTERN.test(tool.args.text)) {
      return evaluateActionClass(
        'delete_files',
        'Text looks like a file deletion command.',
        safety,
      );
    }
    if (SHELL_PATTERN.test(tool.args.text) && !safety.allowShellTool) {
      return evaluateActionClass(
        'shell_command',
        'Shell commands require explicit confirmation (and shell tool is disabled).',
        safety,
      );
    }
    if (PAYMENT_PATTERN.test(tool.args.text)) {
      return evaluateActionClass(
        'payment',
        'Text relates to a payment or financial transaction.',
        safety,
      );
    }
  }

  if (tool.name === 'open_app') {
    if (SHELL_PATTERN.test(tool.args.name) && !safety.allowShellTool) {
      return evaluateActionClass(
        'shell_command',
        `Opening shell/terminal "${tool.args.name}" requires confirmation.`,
        safety,
      );
    }
  }

  if (tool.name === 'click' && tool.args.target) {
    const target = tool.args.target;
    if (DELETE_PATTERN.test(target)) {
      return evaluateActionClass(
        'delete_files',
        `Clicking "${target}" may delete files or data.`,
        safety,
      );
    }
    if (SEND_PATTERN.test(target) || /\b(send|post|publish|reply\s+all)\b/i.test(target)) {
      return evaluateActionClass(
        'send_message',
        `Clicking "${target}" sends a message or publishes content.`,
        safety,
      );
    }
    if (PAYMENT_PATTERN.test(target) || /\b(pay|buy|order|purchase)\b/i.test(target)) {
      return evaluateActionClass(
        'payment',
        `Clicking "${target}" may initiate a purchase or payment.`,
        safety,
      );
    }
  }

  // Passive read-only tools are low risk
  const isPassive =
    tool.name === 'screenshot' ||
    tool.name === 'list_windows' ||
    tool.name === 'list_running_apps' ||
    tool.name === 'read_clipboard' ||
    tool.name === 'wait' ||
    tool.name === 'finish';

  if (isPassive) {
    return {
      level: 'low',
      reason: 'Read-only or completion tool.',
      requiresConfirmation: false,
      blocked: false,
    };
  }

  if (safety.mode === 'ask-always') {
    return {
      level: 'medium',
      reason: `Ask-always mode enabled: confirm "${tool.name}".`,
      requiresConfirmation: true,
      blocked: false,
    };
  }

  return {
    level: 'low',
    reason: 'Standard desktop action.',
    requiresConfirmation: false,
    blocked: false,
  };
}
