import type {
  ActionAuditEntry,
  AgentStatusEvent,
  TaskSummary,
} from '../../shared/types';
import type { ToolCallInput } from '../../shared/schemas';
import type { RiskAssessment } from '../../shared/types';
import { AgentLoop } from './loop';
import type { ProviderRouter } from '../providers/router';
import type { DesktopDriver } from '../desktop/driver';
import type { AppConfig } from '../../shared/schemas';

export class AgentSessionManager {
  private readonly loop: AgentLoop;
  private readonly tasks: TaskSummary[] = [];
  private readonly audit: ActionAuditEntry[] = [];
  private readonly pendingConfirmations = new Map<string, (approved: boolean) => void>();

  constructor(options: {
    router: ProviderRouter;
    driver: DesktopDriver;
    getConfig: () => AppConfig;
    onStatus?: (event: AgentStatusEvent) => void;
  }) {
    this.loop = new AgentLoop({
      router: options.router,
      driver: options.driver,
      getConfig: options.getConfig,
      onStatus: options.onStatus,
      onAudit: (entry) => {
        this.audit.unshift(entry);
        if (this.audit.length > 300) this.audit.pop();
      },
      onConfirm: (id: string, _tool: ToolCallInput, _risk: RiskAssessment) =>
        new Promise<boolean>((resolve) => {
          this.pendingConfirmations.set(id, resolve);
        }),
    });
  }

  async runCommand(command: string): Promise<TaskSummary> {
    if (this.loop.isRunning()) {
      this.stop();
    }
    const summary = await this.loop.run(command);
    this.tasks.unshift(summary);
    if (this.tasks.length > 50) this.tasks.pop();
    return summary;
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
