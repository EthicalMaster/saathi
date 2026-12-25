import type {
  ActionAuditEntry,
  AgentStatusEvent,
  AgentStepLogEntry,
  RiskAssessment,
  TaskSummary,
} from '../../shared/types';
import type { AppConfig, ToolCallInput } from '../../shared/schemas';
import { AgentLoop } from './loop';
import type { ProviderRouter } from '../providers/router';
import type { DesktopDriver } from '../desktop/driver';
import type { ZypBrowserLayer } from '../browser/playwrightLayer';

export class AgentSessionManager {
  private readonly loop: AgentLoop;
  private readonly tasks: TaskSummary[] = [];
  private readonly audit: ActionAuditEntry[] = [];
  private readonly stepsLog: AgentStepLogEntry[] = [];
  private readonly pendingConfirmations = new Map<string, (approved: boolean) => void>();
  private activeCommand: string | null = null;
  private suspendedTask: { command: string; completedSteps: AgentStepLogEntry[] } | null = null;

  constructor(options: {
    router: ProviderRouter;
    driver?: DesktopDriver;
    getDriver?: () => DesktopDriver;
    browser?: ZypBrowserLayer;
    getConfig: () => AppConfig;
    onStatus?: (event: AgentStatusEvent) => void;
    onUiAction?: (action: 'open_dashboard' | 'hide_bar' | 'show_bar') => { ok: boolean; message: string };
    onTaskStart?: () => void;
    onDriverAction?: () => void;
    shouldPauseForUserInput?: () => boolean;
    generateChatReply?: (userText: string, language: 'en' | 'hi' | 'hinglish', signal: AbortSignal) => Promise<string>;
  }) {
    this.loop = new AgentLoop({
      router: options.router,
      driver: options.driver,
      getDriver: options.getDriver,
      browser: options.browser,
      getConfig: options.getConfig,
      onStatus: options.onStatus,
      onUiAction: options.onUiAction,
      onTaskStart: options.onTaskStart,
      onDriverAction: options.onDriverAction,
      shouldPauseForUserInput: options.shouldPauseForUserInput,
      generateChatReply: options.generateChatReply,
      onAudit: (entry) => {
        this.audit.unshift(entry);
        if (this.audit.length > 300) this.audit.pop();
      },
      onStep: (entry) => {
        this.stepsLog.unshift(entry);
        if (this.stepsLog.length > 20) this.stepsLog.pop();
      },
      onConfirm: (id: string, _tool: ToolCallInput, _risk: RiskAssessment) =>
        new Promise<boolean>((resolve) => {
          this.pendingConfirmations.set(id, resolve);
        }),
    });
  }

  getLastSteps(): AgentStepLogEntry[] {
    return [...this.stepsLog];
  }

  getSuspendedTask(): { command: string; completedSteps: AgentStepLogEntry[] } | null {
    return this.suspendedTask
      ? { command: this.suspendedTask.command, completedSteps: [...this.suspendedTask.completedSteps] }
      : null;
  }

  /**
   * Safely pauses the active task at a step boundary, keeping completed steps so the user
   * can redirect ("pehle ye karo") and later resume ("wapas purana kaam").
   */
  pauseForRedirect(reason = 'Paused for redirect'): { command: string; completedSteps: AgentStepLogEntry[] } | null {
    const prev = this.activeCommand ?? this.tasks[0]?.command ?? null;
    if (!prev) return null;
    const completed = this.stepsLog.filter((s) => s.resultOk);
    this.suspendedTask = { command: prev, completedSteps: [...completed] };
    this.stop();
    this.tasks.unshift({
      id: `redir_${Date.now()}`,
      command: prev,
      status: 'aborted',
      summary: `${reason} (kept ${completed.length} completed step(s))`,
      steps: completed.length,
      driverMode: 'Real',
      verdict: 'Paused (Redirect)',
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
    });
    return this.getSuspendedTask();
  }

  async resumeSuspended(): Promise<TaskSummary | null> {
    const saved = this.suspendedTask;
    if (!saved) return null;
    this.suspendedTask = null;
    return this.runCommand(saved.command);
  }

  async runCommand(command: string): Promise<TaskSummary> {
    if (this.loop.isRunning()) {
      this.stop();
    }
    this.activeCommand = command;
    try {
      const summary = await this.loop.run(command);
      this.tasks.unshift(summary);
      if (this.tasks.length > 50) this.tasks.pop();
      return summary;
    } finally {
      if (this.activeCommand === command) this.activeCommand = null;
    }
  }

  stop(): void {
    for (const [, resolve] of this.pendingConfirmations) {
      resolve(false);
    }
    this.pendingConfirmations.clear();
    this.loop.abort();
  }

  respondConfirmation(confirmationId: string, approved: boolean): void {
    const resolve = this.pendingConfirmations.get(confirmationId);
    if (resolve) {
      this.pendingConfirmations.delete(confirmationId);
      resolve(approved);
    }
  }

  getRecentTasks(): TaskSummary[] {
    return [...this.tasks];
  }

  getAuditLogs(): ActionAuditEntry[] {
    return [...this.audit];
  }
}
