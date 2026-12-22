import fs from 'node:fs';
import path from 'node:path';
import type { AgentProfileId } from '../../shared/types';
import { redactIndianPii } from '../navigator/safety';
import type { ExecutionPlan } from '../services/executor';

/**
 * Phase 4 Stage 2: Four-tier local-first memory & context continuity engine.
 * - Working memory: current task state & active entities (file, app, window, URL, last typed, last artifact)
 * - Episodic memory: last 50 persisted tasks (older compressed to one-line summaries)
 * - Semantic memory: stable user facts (never stores IDs/passwords/financial numbers)
 * - Procedural memory (Skill library): verified A6 plans ranked by success/failure count
 */

export interface WorkingMemory {
  currentTask?: string;
  currentProfile?: AgentProfileId;
  activeApp?: string;
  activeWindow?: string;
  activeFile?: string;
  activeUrl?: string;
  lastTypedText?: string;
  lastArtifact?: string;
}

export interface EpisodicEntry {
  id: string;
  goal: string;
  summary: string;
  profileId: AgentProfileId;
  result: 'completed' | 'failed' | 'aborted';
  artifacts: string[];
  entities: { app?: string; file?: string; url?: string };
  timestamp: string;
  compressed?: boolean;
}

export interface SemanticFact {
  key: string;
  value: string;
  source: 'stated' | 'confirmed' | 'learned';
  updatedAt: string;
}

export interface SkillEntry {
  id: string;
  intent: string;
  tokens: string[];
  plan: ExecutionPlan;
  successCount: number;
  failureCount: number;
  lastUsedAt: string;
}

export interface GoalStackItem {
  goal: string;
  profileId: AgentProfileId;
  entities: WorkingMemory;
  pausedAt: string;
}

export type ContinuityKind = 'continue' | 'related' | 'new';

export interface ContinuityDecision {
  kind: ContinuityKind;
  reason: string;
  resolvedEntities: WorkingMemory;
  resumedFromStack?: boolean;
}

const SENSITIVE_FACT_REGEX = /\b(password|passcode|pin|cvv|otp|aadhaar|aadhar|pan\s*card|bank\s*account|credit\s*card|debit\s*card|ifsc|passport)\b/i;

function tokenize(text: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'mein', 'me', 'ka', 'ki', 'ke', 'ko',
    'hai', 'tha', 'thi', 'aur', 'par', 'se', 'karo', 'kholo', 'banao', 'do', 'pe',
  ]);
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^\p{L}\p{N}\p{M}]+/u)
        .filter((t) => t.length >= 2 && !stop.has(t)),
    ),
  ];
}

function overlapScore(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setB = new Set(bTokens);
  const hits = aTokens.filter((t) => setB.has(t)).length;
  return hits / Math.sqrt(aTokens.length * bTokens.length);
}

export function detectContinuity(
  rawCommand: string,
  working: WorkingMemory,
  episodic: EpisodicEntry[],
  goalStack: GoalStackItem[],
): ContinuityDecision {
  const lower = rawCommand.toLowerCase().trim();
  const hasPrev = Boolean(working.activeFile || working.activeApp || episodic.length > 0);

  // Resume interrupted goal stack
  if (
    goalStack.length > 0 &&
    /\b(pehle wala|previous task|resume previous|wapas pehle|continue previous|continue earlier|ab pehle wala)\b/i.test(
      lower,
    )
  ) {
    const top = goalStack[goalStack.length - 1]!;
    return {
      kind: 'continue',
      reason: `Resuming paused goal "${top.goal}" from goal stack`,
      resolvedEntities: { ...top.entities },
      resumedFromStack: true,
    };
  }

  // Referential pronouns / continuation markers in EN / HI / Hinglish
  const isReferential =
    /\b(isme|usme|isko|ise|uska|uski|usko|wahi|yahi|dobara|phir se|save kar|save it|close it|delete it|open it|add .* to it|modify it|update it|undo|revert|wapas|aur ek line|output dikhao|run it|again|same file|that file|pehle wali|that app|this file)\b/i.test(
      lower,
    ) ||
    /(इसमें|उसमें|इसको|इसे|उसे|उसको|उसका|वही|दोबारा|फिर से|पहले वाली)/.test(rawCommand);

  if (isReferential && hasPrev) {
    const wantsPrevFile = /\b(pehle wali|wahi file|same file|last file|that file|us file)\b/i.test(lower);
    const lastWithFile = wantsPrevFile
      ? episodic.find((e) => Boolean(e.entities.file))
      : episodic[0];
    return {
      kind: 'continue',
      reason: wantsPrevFile
        ? 'Resolved earlier file reference from episodic memory'
        : 'Pronoun/continuation marker refers to active task context',
      resolvedEntities: {
        ...working,
        activeFile: working.activeFile ?? lastWithFile?.entities.file,
        activeApp: working.activeApp ?? lastWithFile?.entities.app,
        activeUrl: working.activeUrl ?? lastWithFile?.entities.url,
      },
    };
  }

  // Check lexical similarity to recent episodic tasks or active entity filename/app
  if (episodic.length > 0) {
    const qToks = tokenize(lower);
    const activeBase = working.activeFile
      ? path.basename(working.activeFile, path.extname(working.activeFile)).toLowerCase()
      : '';
    const recentScore = Math.max(
      ...episodic.slice(0, 5).map((e) => overlapScore(qToks, tokenize(`${e.goal} ${e.summary}`))),
    );
    const hitsActiveFile = Boolean(activeBase.length >= 3 && lower.includes(activeBase));
    if (recentScore >= 0.25 || hitsActiveFile) {
      return {
        kind: 'related',
        reason: hitsActiveFile
          ? `Matches active file "${activeBase}"`
          : `Lexical match (${recentScore.toFixed(2)}) with recent task`,
        resolvedEntities: { ...working },
      };
    }
  }

  return {
    kind: 'new',
    reason: 'Independent new request',
    resolvedEntities: {},
  };
}

/**
 * Handles direct voice/typed memory commands ("yaad rakho ...", "bhool jao ...",
 * "pichla kaam kya tha?", "kal maine kya kiya?") without spending LLM tokens.
 */
export function matchMemoryVoiceCommand(
  command: string,
  store: MemoryTierStore,
): { handled: boolean; reply?: string } {
  const trimmed = command.trim();

  const rememberMatch = trimmed.match(/^(?:yaad rakho|remember(?: that)?)\s+(.+)$/i);
  if (rememberMatch?.[1]) {
    const rawFact = rememberMatch[1].trim();
    const res = store.addSemanticFact(`fact_${Date.now()}`, rawFact, 'stated');
    return {
      handled: true,
      reply: res.stored
        ? `Theek hai, maine yaad rakh liya: "${res.value}".`
        : 'Main passwords, Aadhaar/PAN, ya bank details yaad nahi rakhta.',
    };
  }

  const forgetMatch = trimmed.match(/^(?:bhool jao|forget)\s+(.+)$/i);
  if (forgetMatch?.[1]) {
    const needle = forgetMatch[1].trim().toLowerCase();
    const removed = store.forgetMatching(needle);
    return {
      handled: true,
      reply:
        removed > 0
          ? `Theek hai, ${removed} yaad ki hui cheez hata di.`
          : `"${forgetMatch[1].trim()}" ke baare mein koi saved fact nahi mila.`,
    };
  }

  if (/\b(pichla kaam kya tha|what was my last task|last task|abhi kya kiya)\b/i.test(trimmed)) {
    const last = store.getEpisodic()[0];
    return {
      handled: true,
      reply: last
        ? `Aapka pichla kaam tha: "${last.goal}" (${last.result}).`
        : 'Abhi tak koi pichla kaam record nahi hua hai.',
    };
  }

  if (/\b(kal maine kya kiya|what did i do yesterday|recent tasks)\b/i.test(trimmed)) {
    const recent = store.getEpisodic().slice(0, 3);
    return {
      handled: true,
      reply:
        recent.length > 0
          ? `Haal ke kaam: ${recent.map((e) => `"${e.goal}"`).join(', ')}.`
          : 'Koi purana kaam saved nahi hai.',
    };
  }

  return { handled: false };
}

interface PersistedMemoryState {
  version: 1;
  working: WorkingMemory;
  episodic: EpisodicEntry[];
  semantic: SemanticFact[];
  skills: SkillEntry[];
  goalStack: GoalStackItem[];
}

export class MemoryTierStore {
  private working: WorkingMemory = {};
  private episodic: EpisodicEntry[] = [];
  private semantic: SemanticFact[] = [];
  private skills: SkillEntry[] = [];
  private goalStack: GoalStackItem[] = [];
  private readonly filePath?: string;

  constructor(dataDir?: string) {
    if (dataDir) {
      this.filePath = path.join(dataDir, 'memory_tiers.json');
      this.load();
    }
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as PersistedMemoryState;
      this.working = parsed.working ?? {};
      this.episodic = Array.isArray(parsed.episodic) ? parsed.episodic : [];
      this.semantic = Array.isArray(parsed.semantic) ? parsed.semantic : [];
      this.skills = Array.isArray(parsed.skills) ? parsed.skills : [];
      this.goalStack = Array.isArray(parsed.goalStack) ? parsed.goalStack : [];
    } catch {
      // Corrupt memory file ignored cleanly
    }
  }

  private save(): void {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const state: PersistedMemoryState = {
      version: 1,
      working: this.working,
      episodic: this.episodic,
      semantic: this.semantic,
      skills: this.skills,
      goalStack: this.goalStack,
    };
    const tmp = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  getWorking(): WorkingMemory {
    return { ...this.working };
  }

  updateWorking(patch: Partial<WorkingMemory>): void {
    this.working = { ...this.working, ...patch };
    this.save();
  }

  pushGoal(item: GoalStackItem): void {
    this.goalStack.push(item);
    if (this.goalStack.length > 5) this.goalStack.shift();
    this.save();
  }

  popGoal(): GoalStackItem | undefined {
    const item = this.goalStack.pop();
    this.save();
    return item;
  }

  getGoalStack(): GoalStackItem[] {
    return [...this.goalStack];
  }

  recordEpisodic(entry: Omit<EpisodicEntry, 'id' | 'timestamp'>): EpisodicEntry {
    const full: EpisodicEntry = {
      ...entry,
      goal: redactIndianPii(entry.goal),
      summary: redactIndianPii(entry.summary),
      id: `ep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    this.episodic.unshift(full);
    // Keep last 50; compress entries older than 20 into one-line summaries
    if (this.episodic.length > 50) {
      this.episodic.length = 50;
    }
    for (let i = 20; i < this.episodic.length; i++) {
      const old = this.episodic[i]!;
      if (!old.compressed) {
        old.summary = old.summary.slice(0, 90);
        old.compressed = true;
      }
    }
    this.save();
    return full;
  }

  getEpisodic(): EpisodicEntry[] {
    return [...this.episodic];
  }

  addSemanticFact(
    key: string,
    rawValue: string,
    source: SemanticFact['source'] = 'stated',
  ): { stored: boolean; value?: string } {
    if (SENSITIVE_FACT_REGEX.test(rawValue) || SENSITIVE_FACT_REGEX.test(key)) {
      return { stored: false };
    }
    const clean = redactIndianPii(rawValue).trim().slice(0, 240);
    if (!clean || clean.includes('[REDACTED_')) {
      return { stored: false };
    }
    this.semantic = this.semantic.filter((f) => f.key !== key);
    this.semantic.push({ key, value: clean, source, updatedAt: new Date().toISOString() });
    if (this.semantic.length > 100) this.semantic.shift();
    this.save();
    return { stored: true, value: clean };
  }

  getSemantic(): SemanticFact[] {
    return [...this.semantic];
  }

  forgetMatching(needle: string): number {
    const before = this.semantic.length;
    const lower = needle.toLowerCase();
    this.semantic = this.semantic.filter(
      (f) => !f.key.toLowerCase().includes(lower) && !f.value.toLowerCase().includes(lower),
    );
    const removed = before - this.semantic.length;
    if (removed > 0) this.save();
    return removed;
  }

  saveSkill(intent: string, plan: ExecutionPlan): SkillEntry {
    const tokens = tokenize(intent);
    const norm = intent.trim().toLowerCase();
    const existing = this.skills.find((s) => s.intent.trim().toLowerCase() === norm);
    if (existing) {
      existing.plan = plan;
      existing.successCount += 1;
      existing.lastUsedAt = new Date().toISOString();
      this.save();
      return existing;
    }
    const skill: SkillEntry = {
      id: `sk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      intent: intent.trim(),
      tokens,
      plan,
      successCount: 1,
      failureCount: 0,
      lastUsedAt: new Date().toISOString(),
    };
    this.skills.push(skill);
    if (this.skills.length > 80) this.skills.shift();
    this.save();
    return skill;
  }

  recordSkillOutcome(id: string, ok: boolean): void {
    const s = this.skills.find((k) => k.id === id);
    if (!s) return;
    if (ok) s.successCount += 1;
    else s.failureCount += 1;
    s.lastUsedAt = new Date().toISOString();
    this.save();
  }

  findSkill(command: string, minScore = 0.65): SkillEntry | null {
    const qToks = tokenize(command);
    if (qToks.length === 0) return null;
    let best: SkillEntry | null = null;
    let bestRank = -1;

    for (const s of this.skills) {
      const sim = overlapScore(qToks, s.tokens);
      const reliability = s.successCount / Math.max(1, s.successCount + s.failureCount);
      // Demote failing skills sharply
      if (sim < minScore || reliability < 0.5) continue;
      const rank = sim * 0.7 + reliability * 0.3;
      if (rank > bestRank) {
        bestRank = rank;
        best = s;
      }
    }
    return best;
  }

  getSkills(): SkillEntry[] {
    return [...this.skills];
  }

  detectContinuity(command: string): ContinuityDecision {
    return detectContinuity(command, this.working, this.episodic, this.goalStack);
  }

  /**
   * Build a compact token-capped (~800 token / ~3200 char) context pack
   * with a stable prefix layout for provider prompt caching.
   */
  buildContextPack(query: string, activeWindow?: string, openWindows: string[] = []): string {
    const qToks = tokenize(query);
    const relevantEpisodic = [...this.episodic]
      .map((e, idx) => ({
        e,
        score: overlapScore(qToks, tokenize(`${e.goal} ${e.summary}`)) + (idx < 3 ? 0.25 : 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => `- [${x.e.result}] ${x.e.goal} -> ${x.e.summary}`);

    const facts = this.semantic.slice(-8).map((f) => `- ${f.value}`);
    const matchedSkill = this.findSkill(query, 0.5);

    const parts: string[] = [
      `[User Facts]\n${facts.join('\n') || '- none'}`,
      `[Working State]\nactiveApp=${this.working.activeApp ?? 'none'} activeFile=${this.working.activeFile ?? 'none'} activeWindow=${activeWindow ?? this.working.activeWindow ?? 'none'}`,
      `[Open Windows]\n${openWindows.slice(0, 10).join(', ') || 'none'}`,
      `[Recent Relevant Tasks]\n${relevantEpisodic.join('\n') || '- none'}`,
    ];
    if (matchedSkill) {
      parts.push(`[Matching Skill]\n${matchedSkill.intent} (ok=${matchedSkill.successCount})`);
    }
    return parts.join('\n\n').slice(0, 3200);
  }

  exportAll(): PersistedMemoryState {
    return {
      version: 1,
      working: this.getWorking(),
      episodic: this.getEpisodic(),
      semantic: this.getSemantic(),
      skills: this.getSkills(),
      goalStack: this.getGoalStack(),
    };
  }

  forgetEverything(): void {
    this.working = {};
    this.episodic = [];
    this.semantic = [];
    this.skills = [];
    this.goalStack = [];
    if (this.filePath && fs.existsSync(this.filePath)) {
      fs.rmSync(this.filePath, { force: true });
    }
  }
}
