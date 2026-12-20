import type { ToolCallInput } from '../../shared/schemas';
import { didScreenChange } from '../desktop/screenshot';

export interface VerificationResult {
  changed: boolean;
  shouldReplan: boolean;
  feedback: string;
}

const EXPECT_CHANGE_TOOLS = new Set<ToolCallInput['name']>([
  'click',
  'drag',
  'type',
  'key',
  'scroll',
  'open_app',
  'focus_window',
  'open_url',
]);

export function verifyActionOutcome(
  tool: ToolCallInput,
  beforeHash: string,
  afterHash: string,
  actionOk: boolean,
  actionMessage: string,
): VerificationResult {
  if (!actionOk) {
    return {
      changed: false,
      shouldReplan: true,
      feedback: `Action "${tool.name}" failed: ${actionMessage}. Re-observe and try a different approach.`,
    };
  }

  if (!EXPECT_CHANGE_TOOLS.has(tool.name)) {
    return {
      changed: didScreenChange(beforeHash, afterHash),
      shouldReplan: false,
      feedback: actionMessage,
    };
  }

  const changed = didScreenChange(beforeHash, afterHash);
  if (!changed) {
    return {
      changed: false,
      shouldReplan: true,
      feedback: `Action "${tool.name}" executed, but the screen did not change (hash unchanged). Try a keyboard shortcut, scrolling, waiting, or an alternate target.`,
    };
  }

  return {
    changed: true,
    shouldReplan: false,
    feedback: `${actionMessage} (verified: screen updated).`,
  };
}

export class LoopDetector {
  private readonly history: string[] = [];

  constructor(private readonly maxRepeats = 3) {}

  record(tool: ToolCallInput): boolean {
    const signature = `${tool.name}:${JSON.stringify(tool.args)}`;
    this.history.push(signature);
    if (this.history.length > 20) {
      this.history.shift();
    }
    const recent = this.history.slice(-this.maxRepeats);
    return recent.length === this.maxRepeats && recent.every((s) => s === signature);
  }

  reset(): void {
    this.history.length = 0;
  }
}
