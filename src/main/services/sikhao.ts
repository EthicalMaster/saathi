import type { ExecutionPlan, PlanStep } from './executor';

export interface RecordedAction {
  kind: 'open_app' | 'focus_window' | 'click_control' | 'type' | 'key';
  windowTitle?: string;
  controlName?: string;
  text?: string;
  combo?: string;
  isPassword?: boolean;
  screenHash?: string;
  timestamp: string;
}

/**
 * Sikhao ("teach by doing"): records user actions by intent and control name
 * (NEVER pixel coordinates, NEVER passwords/sensitive fields), then compiles
 * them into a reusable, parameterised A6 ExecutionPlan saved in Routines.
 */
export class SikhaoRecorder {
  private recording = false;
  private actions: RecordedAction[] = [];

  isRecording(): boolean {
    return this.recording;
  }

  start(): void {
    this.recording = true;
    this.actions = [];
  }

  record(action: Omit<RecordedAction, 'timestamp'>): boolean {
    if (!this.recording) return false;
    // Hard rule: never record password fields or sensitive inputs
    if (
      action.isPassword ||
      /password|pin|cvv|otp|aadhaar|pan\s*no/i.test(action.controlName ?? '')
    ) {
      return false;
    }
    this.actions.push({ ...action, timestamp: new Date().toISOString() });
    return true;
  }

  stop(goal = 'Recorded Sikhao routine'): ExecutionPlan {
    this.recording = false;
    const steps: PlanStep[] = this.actions.map((a) => {
      switch (a.kind) {
        case 'open_app':
          return {
            op: 'tool',
            tool: 'open_app',
            args: { name: a.controlName ?? '' },
            onFailure: 'patch',
          };
        case 'focus_window':
          return {
            op: 'tool',
            tool: 'focus_window',
            args: { title: a.windowTitle ?? '' },
            onFailure: 'patch',
          };
        case 'click_control':
          return {
            op: 'tool',
            tool: 'click',
            args: { target: a.controlName ?? '' },
            onFailure: 'patch',
          };
        case 'type':
          return {
            op: 'tool',
            tool: 'type',
            args: { text: a.text ?? '' },
            onFailure: 'patch',
          };
        case 'key':
          return {
            op: 'tool',
            tool: 'key',
            args: { combo: a.combo ?? '' },
            onFailure: 'patch',
          };
      }
    });
    return {
      goal,
      steps,
      maxWallTimeMs: 120000,
    };
  }

  getActions(): RecordedAction[] {
    return [...this.actions];
  }
}

export function isSikhaoStartPhrase(cmd: string): boolean {
  return /\b(?:saathi[, ]+)?(?:seekho|sikhao|start recording)\b/i.test(cmd);
}

export function isSikhaoStopPhrase(cmd: string): boolean {
  return /\b(?:ho gaya|stop recording|recording band karo)\b/i.test(cmd);
}
