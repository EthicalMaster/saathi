import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const HabitEntrySchema = z.object({
  id: z.string(),
  triggerPhrase: z.string().min(1),
  preferredAction: z.string().min(1),
  evidenceCount: z.number().int().min(1),
  weight: z.number().min(0).max(1),
  status: z.enum(['candidate', 'active']),
  lastUsedAt: z.string(),
  createdAt: z.string(),
});

export type HabitEntry = z.infer<typeof HabitEntrySchema>;

/**
 * Learns user habits only after repeated evidence (minEvidence = 3),
 * decays unused habits exponentially (half-life = 30 days),
 * gates promotion on held-out accuracy not dropping, and supports full view/edit/reset.
 */
export class HabitStore {
  private readonly filePath: string;
  private habits: HabitEntry[] = [];
  private readonly minEvidence: number;
  private readonly halfLifeDays: number;

  constructor(dataDir: string, opts: { minEvidence?: number; halfLifeDays?: number } = {}) {
    this.filePath = path.join(dataDir, 'habits.json');
    this.minEvidence = opts.minEvidence ?? 3;
    this.halfLifeDays = opts.halfLifeDays ?? 30;
    this.load();
  }

  load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        this.habits = z
          .array(HabitEntrySchema)
          .parse(JSON.parse(fs.readFileSync(this.filePath, 'utf8')));
      }
    } catch {
      this.habits = [];
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.habits, null, 2), 'utf8');
  }

  observe(
    triggerPhrase: string,
    preferredAction: string,
    heldOutCheck?: { beforeAcc: number; afterAcc: number },
    nowMs = Date.now(),
  ): HabitEntry | null {
    const key = triggerPhrase.trim().toLowerCase();
    const action = preferredAction.trim();
    if (!key || !action) return null;

    if (heldOutCheck && heldOutCheck.afterAcc < heldOutCheck.beforeAcc) {
      return null; // Held-out regression gate: reject change that hurts held-out accuracy
    }

    const nowIso = new Date(nowMs).toISOString();
    const existing = this.habits.find((h) => h.triggerPhrase === key);
    if (existing) {
      existing.preferredAction = action;
      existing.evidenceCount += 1;
      existing.weight = Math.min(1, Number((existing.weight + 0.25).toFixed(3)));
      existing.lastUsedAt = nowIso;
      if (existing.evidenceCount >= this.minEvidence) {
        existing.status = 'active';
      }
      this.save();
      return existing;
    }

    const entry: HabitEntry = {
      id: `hab_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      triggerPhrase: key,
      preferredAction: action,
      evidenceCount: 1,
      weight: 0.4,
      status: this.minEvidence <= 1 ? 'active' : 'candidate',
      lastUsedAt: nowIso,
      createdAt: nowIso,
    };
    this.habits.push(entry);
    this.save();
    return entry;
  }

  decayUnused(nowMs = Date.now()): { removed: number } {
    let removed = 0;
    const kept: HabitEntry[] = [];
    for (const h of this.habits) {
      const ageDays = Math.max(0, (nowMs - Date.parse(h.lastUsedAt)) / 86_400_000);
      const decayed = h.weight * Math.pow(0.5, ageDays / this.halfLifeDays);
      if (decayed < 0.2) {
        removed += 1;
        continue;
      }
      kept.push({ ...h, weight: Number(decayed.toFixed(3)) });
    }
    this.habits = kept;
    this.save();
    return { removed };
  }

  list(): HabitEntry[] {
    return [...this.habits];
  }

  update(id: string, patch: { triggerPhrase?: string; preferredAction?: string }): HabitEntry | null {
    const h = this.habits.find((x) => x.id === id);
    if (!h) return null;
    if (patch.triggerPhrase?.trim()) h.triggerPhrase = patch.triggerPhrase.trim().toLowerCase();
    if (patch.preferredAction?.trim()) h.preferredAction = patch.preferredAction.trim();
    this.save();
    return h;
  }

  delete(id: string): boolean {
    const before = this.habits.length;
    this.habits = this.habits.filter((h) => h.id !== id);
    this.save();
    return this.habits.length < before;
  }

  resetAll(): void {
    this.habits = [];
    if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
  }
}
