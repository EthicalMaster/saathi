import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const TaskFeedbackSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  command: z.string(),
  rating: z.enum(['up', 'down']),
  correction: z.string().optional(),
  source: z.enum(['ui', 'voice']).default('ui'),
  timestamp: z.string(),
});

export type TaskFeedbackEntry = z.infer<typeof TaskFeedbackSchema>;

export class FeedbackStore {
  private readonly filePath: string;
  private entries: TaskFeedbackEntry[] = [];

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'feedback.json');
    this.load();
  }

  load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        this.entries = z
          .array(TaskFeedbackSchema)
          .parse(JSON.parse(fs.readFileSync(this.filePath, 'utf8')));
      }
    } catch {
      this.entries = [];
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf8');
  }

  record(input: {
    taskId: string;
    command: string;
    rating: 'up' | 'down';
    correction?: string;
    source?: 'ui' | 'voice';
  }): TaskFeedbackEntry {
    const entry: TaskFeedbackEntry = {
      id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      taskId: input.taskId,
      command: input.command.slice(0, 300),
      rating: input.rating,
      correction: input.correction?.trim().slice(0, 300) || undefined,
      source: input.source ?? 'ui',
      timestamp: new Date().toISOString(),
    };
    this.entries.unshift(entry);
    if (this.entries.length > 200) this.entries.length = 200;
    this.save();
    return entry;
  }

  list(): TaskFeedbackEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries = [];
    if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
  }
}
