import type { ToolCallInput } from '../../shared/schemas';
import type { WindowInfo } from '../../shared/types';

export interface PreconditionContext {
  userCommand: string;
  openWindows: WindowInfo[];
  browserConnected: boolean;
  previousFocusFailed?: boolean;
}

export interface PreconditionResult {
  ok: boolean;
  reason?: string;
}

const DUPLICATE_CONDITION_RE =
  /\b(if\s+(?:two|2|multiple|more than one)|duplicate|extra\s+window|do\s+.+\s+khule|ek\s+band\s+karo|close\s+one)\b/i;

/**
 * Deterministic 0-token conditional precondition guard evaluated BEFORE executing
 * actions. Prevents irrational blind execution (e.g., typing into the wrong window
 * when focus failed, closing the only browser when asked to close a duplicate, or
 * calling DOM clicks when no browser is attached).
 */
export function evaluateToolPrecondition(
  tool: ToolCallInput,
  ctx: PreconditionContext,
): PreconditionResult {
  const wins = ctx.openWindows;

  // Never blindly type or hit shortcuts if a preceding focus_window failed in the same batch
  if (ctx.previousFocusFailed && (tool.name === 'type' || tool.name === 'key')) {
    return {
      ok: false,
      reason: 'Skipped because focusing the target window failed — refusing to type/send keys into the wrong window.',
    };
  }

  if (tool.name === 'focus_window') {
    const needle = tool.args.title.trim().toLowerCase();
    const matches = wins.filter(
      (w) => w.title.toLowerCase().includes(needle) || w.processName.toLowerCase().includes(needle),
    );
    if (wins.length > 0 && matches.length === 0) {
      const list = wins.slice(0, 10).map((w) => `"${w.title}" (${w.processName})`).join(', ');
      return {
        ok: false,
        reason: `Precondition failed: no open window matches "${tool.args.title}". Open windows: ${list}`,
      };
    }
  }

  if (tool.name === 'close_window' && tool.args.title) {
    const needle = tool.args.title.trim().toLowerCase();
    const matches = wins.filter(
      (w) => w.title.toLowerCase().includes(needle) || w.processName.toLowerCase().includes(needle),
    );
    if (wins.length > 0 && matches.length === 0) {
      return {
        ok: false,
        reason: `Precondition failed: cannot close "${tool.args.title}" because no matching window is open.`,
      };
    }
    // Conditional guard: "if two chromes are open, close one" MUST NOT close the sole window!
    if (DUPLICATE_CONDITION_RE.test(ctx.userCommand) && wins.length > 0 && matches.length < 2) {
      const proc = matches[0]?.processName.toLowerCase();
      const sameProcCount = proc ? wins.filter((w) => w.processName.toLowerCase() === proc).length : matches.length;
      if (sameProcCount < 2) {
        return {
          ok: false,
          reason: `Condition not met: only ${sameProcCount} matching window is open, so nothing was closed.`,
        };
      }
    }
  }

  if (tool.name === 'close_app') {
    const needle = tool.args.name.trim().toLowerCase();
    const matches = wins.filter(
      (w) => w.processName.toLowerCase().includes(needle) || w.title.toLowerCase().includes(needle),
    );
    if (DUPLICATE_CONDITION_RE.test(ctx.userCommand) && wins.length > 0 && matches.length < 2) {
      return {
        ok: false,
        reason: `Condition not met: only ${matches.length} matching "${tool.args.name}" window is open — refused to close it.`,
      };
    }
  }

  if (
    tool.name === 'browser_list_tabs' ||
    tool.name === 'browser_switch_tab' ||
    tool.name === 'browser_read_dom' ||
    tool.name === 'browser_click_dom' ||
    tool.name === 'browser_type_dom'
  ) {
    if (!ctx.browserConnected) {
      return {
        ok: false,
        reason: 'Precondition failed: browser is not attached or open yet. Call browser_attach_or_open first.',
      };
    }
  }

  return { ok: true };
}
