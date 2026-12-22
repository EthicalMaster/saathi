import fs from 'node:fs';
import path from 'node:path';

export interface TaskReport {
  done: string[];
  notDone: string[];
  why: string;
  whatITried: string[];
}

export interface TaskJournalEntry {
  id: string;
  goal: string;
  definitionOfDone: string;
  profileId: string;
  status: 'running' | 'paused_quota' | 'crashed' | 'completed' | 'failed' | 'aborted';
  plan?: unknown;
  completedCheckpoints: string[];
  currentStep: number;
  observationSummaries: string[];
  attempts: Array<{ action: string; ok: boolean; detail: string; at: string }>;
  strategyChanges: number;
  pauseUntil?: string;
  report?: TaskReport;
  createdAt: string;
  updatedAt: string;
}

export class TaskJournalStore {
  private readonly dir: string;

  constructor(baseDataDir: string) {
    this.dir = path.join(baseDataDir, 'journals');
  }

  private fileFor(id: string): string {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.dir, `${safeId}.json`);
  }

  create(params: {
    id: string;
    goal: string;
    definitionOfDone: string;
    profileId: string;
    plan?: unknown;
  }): TaskJournalEntry {
    const now = new Date().toISOString();
    const entry: TaskJournalEntry = {
      id: params.id,
      goal: params.goal,
      definitionOfDone: params.definitionOfDone,
      profileId: params.profileId,
      status: 'running',
      plan: params.plan,
      completedCheckpoints: [],
      currentStep: 0,
      observationSummaries: [],
      attempts: [],
      strategyChanges: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.save(entry);
    return entry;
  }

  save(entry: TaskJournalEntry): void {
    fs.mkdirSync(this.dir, { recursive: true });
    entry.updatedAt = new Date().toISOString();
    const file = this.fileFor(entry.id);
    const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(entry, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }

  load(id: string): TaskJournalEntry | null {
    const file = this.fileFor(id);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as TaskJournalEntry;
    } catch {
      return null;
    }
  }

  markCheckpoint(entry: TaskJournalEntry, checkpointName: string, stepIndex: number): void {
    if (!entry.completedCheckpoints.includes(checkpointName)) {
      entry.completedCheckpoints.push(checkpointName);
    }
    entry.currentStep = stepIndex;
    this.save(entry);
  }

  recordAttempt(
    entry: TaskJournalEntry,
    action: string,
    ok: boolean,
    detail: string,
  ): void {
    entry.attempts.push({ action, ok, detail, at: new Date().toISOString() });
    if (entry.attempts.length > 100) entry.attempts.shift();
    this.save(entry);
  }

  recordObservation(entry: TaskJournalEntry, summary: string): void {
    entry.observationSummaries.push(summary);
    if (entry.observationSummaries.length > 30) entry.observationSummaries.shift();
    this.save(entry);
  }

  finalize(
    entry: TaskJournalEntry,
    status: 'completed' | 'failed' | 'aborted',
    report: TaskReport,
  ): TaskJournalEntry {
    entry.status = status;
    entry.report = report;
    this.save(entry);
    return entry;
  }

  /**
   * Find tasks that were interrupted by crash, restart, or quota pause so they can resume.
   */
  findResumable(): TaskJournalEntry[] {
    if (!fs.existsSync(this.dir)) return [];
    const resumable: TaskJournalEntry[] = [];
    for (const file of fs.readdirSync(this.dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const entry = JSON.parse(
          fs.readFileSync(path.join(this.dir, file), 'utf8'),
        ) as TaskJournalEntry;
        if (
          entry.status === 'running' ||
          entry.status === 'paused_quota' ||
          entry.status === 'crashed'
        ) {
          resumable.push(entry);
        }
      } catch {
        // Ignore corrupt individual journal file
      }
    }
    return resumable.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
