import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { TaskJournalEntry, TaskJournalStore } from './taskJournal';

export const WatcherConditionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('window_appears'), titleContains: z.string().min(1) }),
  z.object({ kind: z.literal('window_closes'), titleContains: z.string().min(1) }),
  z.object({ kind: z.literal('process_exists'), processName: z.string().min(1) }),
  z.object({ kind: z.literal('process_exits'), processName: z.string().min(1) }),
  z.object({ kind: z.literal('build_failed'), appOrTitle: z.string().min(1) }),
  z.object({ kind: z.literal('file_exists'), filePath: z.string().min(1) }),
  z.object({ kind: z.literal('file_stable'), filePath: z.string().min(1), stableMs: z.number().int().min(100).default(1000) }),
  z.object({ kind: z.literal('ocr_contains'), text: z.string().min(1) }),
  z.object({ kind: z.literal('region_changed'), previousHash: z.string() }),
  z.object({ kind: z.literal('url_matches'), pattern: z.string().min(1) }),
]);

export type WatcherCondition = z.infer<typeof WatcherConditionSchema>;

export const PlanStepSchema: z.ZodType<PlanStep, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.discriminatedUnion('op', [
    z.object({
      op: z.literal('tool'),
      id: z.string().optional(),
      tool: z.string().min(1),
      args: z.record(z.unknown()).default({}),
      timeoutMs: z.number().int().min(100).max(60000).optional(),
      onFailure: z.enum(['patch', 'skip', 'abort']).default('patch'),
    }),
    z.object({
      op: z.literal('wait_for'),
      condition: WatcherConditionSchema,
      timeoutMs: z.number().int().min(100).max(60000).default(5000),
      pollMs: z.number().int().min(50).max(2000).default(150),
    }),
    z.object({
      op: z.literal('set_var'),
      key: z.string().min(1),
      value: z.string(),
    }),
    z.object({
      op: z.literal('checkpoint'),
      name: z.string().min(1),
      verify: WatcherConditionSchema.optional(),
    }),
    z.object({
      op: z.literal('if'),
      varKey: z.string().min(1),
      equals: z.string(),
      then: z.array(PlanStepSchema),
      else: z.array(PlanStepSchema).default([]),
    }),
    z.object({
      op: z.literal('for_each'),
      varKey: z.string().min(1),
      items: z.array(z.string()),
      body: z.array(PlanStepSchema),
    }),
  ]),
);

export type PlanStep =
  | {
      op: 'tool';
      id?: string;
      tool: string;
      args: Record<string, unknown>;
      timeoutMs?: number;
      onFailure: 'patch' | 'skip' | 'abort';
    }
  | {
      op: 'wait_for';
      condition: WatcherCondition;
      timeoutMs: number;
      pollMs: number;
    }
  | { op: 'set_var'; key: string; value: string }
  | { op: 'checkpoint'; name: string; verify?: WatcherCondition }
  | { op: 'if'; varKey: string; equals: string; then: PlanStep[]; else: PlanStep[] }
  | { op: 'for_each'; varKey: string; items: string[]; body: PlanStep[] };

export const ExecutionPlanSchema = z.object({
  goal: z.string().min(1),
  steps: z.array(PlanStepSchema),
  maxWallTimeMs: z.number().int().min(500).max(600000).default(120000),
});

export type ExecutionPlan = z.infer<typeof ExecutionPlanSchema>;

export function isPathInsideApprovedFolders(
  candidatePath: string,
  approvedFolders: string[],
): boolean {
  if (approvedFolders.length === 0) return false;
  const resolvedCandidate = path.resolve(candidatePath).toLowerCase();
  return approvedFolders.some((dir) => {
    const resolvedDir = path.resolve(dir).toLowerCase();
    return (
      resolvedCandidate === resolvedDir ||
      resolvedCandidate.startsWith(resolvedDir + path.sep)
    );
  });
}

function interpolateVars(input: unknown, vars: Record<string, string>): unknown {
  if (typeof input === 'string') {
    return input.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_m, k: string) => vars[k] ?? '');
  }
  if (Array.isArray(input)) {
    return input.map((item) => interpolateVars(item, vars));
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      out[k] = interpolateVars(v, vars);
    }
    return out;
  }
  return input;
}

export interface ExecutorContext {
  allowedTools: Set<string>;
  approvedFolders: string[];
  signal: AbortSignal;
  runTool: (
    tool: string,
    args: Record<string, unknown>,
    timeoutMs: number,
  ) => Promise<{ ok: boolean; message: string }>;
  checkWatcher: (condition: WatcherCondition) => Promise<boolean>;
  onPatchNeeded?: (
    stepIndex: number,
    step: PlanStep,
    error: string,
    vars: Record<string, string>,
  ) => Promise<PlanStep[] | null>;
  journal?: TaskJournalEntry;
  journalStore?: TaskJournalStore;
}

export interface ExecutorResult {
  ok: boolean;
  stepsExecuted: number;
  modelPatchCalls: number;
  aborted: boolean;
  error?: string;
  vars: Record<string, string>;
}

/**
 * Validate a plan against schema, registered tool allowlist, and approved folders.
 * Rejects unknown tools and any file path outside approved folders before execution starts.
 */
export function validatePlan(
  rawPlan: unknown,
  allowedTools: Set<string>,
  approvedFolders: string[],
): ExecutionPlan {
  const plan = ExecutionPlanSchema.parse(rawPlan);

  const checkSteps = (steps: PlanStep[]): void => {
    for (const step of steps) {
      if (step.op === 'tool') {
        if (!allowedTools.has(step.tool)) {
          throw new Error(`Disallowed or unknown tool in plan: "${step.tool}"`);
        }
        const pathArg =
          typeof step.args['filePath'] === 'string'
            ? step.args['filePath']
            : typeof step.args['path'] === 'string'
              ? step.args['path']
              : undefined;
        if (pathArg && !pathArg.includes('{{') && !isPathInsideApprovedFolders(pathArg, approvedFolders)) {
          throw new Error(`Path outside approved folders blocked: "${pathArg}"`);
        }
      } else if (step.op === 'if') {
        checkSteps(step.then);
        checkSteps(step.else);
      } else if (step.op === 'for_each') {
        checkSteps(step.body);
      }
    }
  };

  checkSteps(plan.steps);
  return plan;
}

export async function runExecutionPlan(
  rawPlan: unknown,
  ctx: ExecutorContext,
  startStep = 0,
): Promise<ExecutorResult> {
  const plan = validatePlan(rawPlan, ctx.allowedTools, ctx.approvedFolders);
  const startMs = Date.now();
  const vars: Record<string, string> = {};
  let stepsExecuted = 0;
  let modelPatchCalls = 0;

  const checkAbort = () => {
    if (ctx.signal.aborted) {
      const err = new Error('Plan aborted');
      err.name = 'AbortError';
      throw err;
    }
    if (Date.now() - startMs > plan.maxWallTimeMs) {
      throw new Error(`Plan exceeded global time budget (${plan.maxWallTimeMs}ms)`);
    }
  };

  const executeSingleWatcher = async (
    cond: WatcherCondition,
    timeoutMs: number,
    pollMs: number,
  ): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      checkAbort();
      if (cond.kind === 'file_exists') {
        if (fs.existsSync(cond.filePath)) return true;
      } else if (await ctx.checkWatcher(cond)) {
        return true;
      }
      await new Promise((r) => setTimeout(r, Math.min(pollMs, 50)));
    }
    return false;
  };

  const runList = async (steps: PlanStep[], fromIdx: number): Promise<void> => {
    for (let i = fromIdx; i < steps.length; i++) {
      checkAbort();
      const step = steps[i]!;
      stepsExecuted++;

      if (step.op === 'set_var') {
        vars[step.key] = String(interpolateVars(step.value, vars));
        continue;
      }

      if (step.op === 'if') {
        const branch = vars[step.varKey] === step.equals ? step.then : step.else;
        await runList(branch, 0);
        continue;
      }

      if (step.op === 'for_each') {
        for (const item of step.items) {
          checkAbort();
          vars[step.varKey] = item;
          await runList(step.body, 0);
        }
        continue;
      }

      if (step.op === 'wait_for') {
        const ok = await executeSingleWatcher(step.condition, step.timeoutMs, step.pollMs);
        if (!ok) {
          throw new Error(`Watcher timed out: ${step.condition.kind}`);
        }
        continue;
      }

      if (step.op === 'checkpoint') {
        if (step.verify) {
          const ok = await executeSingleWatcher(step.verify, 2000, 100);
          if (!ok) {
            if (ctx.onPatchNeeded) {
              modelPatchCalls++;
              const patch = await ctx.onPatchNeeded(i, step, `Checkpoint "${step.name}" failed`, vars);
              if (patch && patch.length > 0) {
                validatePlan({ goal: 'patch', steps: patch }, ctx.allowedTools, ctx.approvedFolders);
                await runList(patch, 0);
                continue;
              }
            }
            throw new Error(`Checkpoint "${step.name}" failed verification`);
          }
        }
        if (ctx.journal && ctx.journalStore) {
          ctx.journalStore.markCheckpoint(ctx.journal, step.name, i + 1);
        }
        continue;
      }

      // op === 'tool'
      const interpolatedArgs = interpolateVars(step.args, vars) as Record<string, unknown>;
      const pathArg =
        typeof interpolatedArgs['filePath'] === 'string'
          ? interpolatedArgs['filePath']
          : typeof interpolatedArgs['path'] === 'string'
            ? interpolatedArgs['path']
            : undefined;
      if (pathArg && !isPathInsideApprovedFolders(pathArg, ctx.approvedFolders)) {
        throw new Error(`Path outside approved folders blocked: "${pathArg}"`);
      }

      const timeoutMs = step.timeoutMs ?? 15000;
      const res = await ctx.runTool(step.tool, interpolatedArgs, timeoutMs);
      if (ctx.journal && ctx.journalStore) {
        ctx.journalStore.recordAttempt(ctx.journal, step.tool, res.ok, res.message);
        ctx.journal.currentStep = i + 1;
        ctx.journalStore.save(ctx.journal);
      }

      if (!res.ok) {
        if (step.onFailure === 'skip') continue;
        if (step.onFailure === 'patch' && ctx.onPatchNeeded) {
          modelPatchCalls++;
          const patch = await ctx.onPatchNeeded(i, step, res.message, vars);
          if (patch && patch.length > 0) {
            validatePlan({ goal: 'patch', steps: patch }, ctx.allowedTools, ctx.approvedFolders);
            await runList(patch, 0);
            continue;
          }
        }
        throw new Error(`Step ${i} (${step.tool}) failed: ${res.message}`);
      }
    }
  };

  try {
    await runList(plan.steps, startStep);
    return { ok: true, stepsExecuted, modelPatchCalls, aborted: false, vars };
  } catch (err) {
    if (ctx.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { ok: false, stepsExecuted, modelPatchCalls, aborted: true, error: 'Aborted', vars };
    }
    return {
      ok: false,
      stepsExecuted,
      modelPatchCalls,
      aborted: false,
      error: err instanceof Error ? err.message : String(err),
      vars,
    };
  }
}
