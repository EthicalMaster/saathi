import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { AgentRuntime } from '../../src/main/runtime/agentRuntime';
import { runExecutionPlan, validatePlan } from '../../src/main/services/executor';
import { PerceptionService } from '../../src/main/services/perception';
import { QuotaScheduler } from '../../src/main/services/quotaScheduler';
import { TaskJournalStore } from '../../src/main/services/taskJournal';
import {
  createDefaultToolRegistry,
  loadAgentProfiles,
  orchestrateProfile,
} from '../../src/main/tools/registry';

const tempDirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-pa-'));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe('Phase A Foundation (A1–A7)', () => {
  it('A1 Perception returns "no change" with zero model tokens on unchanged screen', async () => {
    let now = 1000;
    const p = new PerceptionService({ cacheTtlMs: 100, now: () => now });
    const driver = new MockDesktopDriver();

    const obs1 = await p.observe(driver, { maxLevel: 3 });
    expect(obs1.noChange).toBe(false);
    expect(obs1.tokensUsed).toBeGreaterThan(0);

    // Advance past brief TTL without changing screen
    now += 500;
    const obs2 = await p.observe(driver, { maxLevel: 3 });
    expect(obs2.noChange).toBe(true);
    expect(obs2.summary).toBe('no change');
    expect(obs2.tokensUsed).toBe(0);
    expect(p.getTokensByLevel().level3).toBe(obs1.tokensUsed);
  });

  it('A2 QuotaScheduler learns limits, handles 429 storm, and pauses/resumes', () => {
    let now = 1000;
    const dir = makeTmp();
    const qs = new QuotaScheduler({ dataDir: dir, now: () => now });
    qs.setLimits('groq', 'm1', { rpm: 2, tpm: 1000, rpd: 10 });
    qs.learnFromHeaders('gemini', 'g1', { limitRequests: 5, remainingRequests: 5 });

    // Pick gemini (5/5 = 1.0) vs groq (2/2 = 1.0), consume groq twice -> exhaust RPM
    qs.consume('groq', 'm1', 100);
    qs.consume('groq', 'm1', 100);
    expect(qs.canAcquire('groq', 'm1', 100).ok).toBe(false);

    // Simulate 429 storm on both providers
    qs.record429('groq', 'm1', 5000);
    qs.record429('gemini', 'g1', 3000);
    const exhausted = qs.pickBestCandidate([
      { providerId: 'groq', modelId: 'm1' },
      { providerId: 'gemini', modelId: 'g1' },
    ]);
    expect(exhausted.allExhausted).toBe(true);
    expect(exhausted.waitMs).toBe(3000);

    // After cooldown, Gemini resumes automatically!
    now += 3100;
    const resumed = qs.pickBestCandidate([
      { providerId: 'groq', modelId: 'm1' },
      { providerId: 'gemini', modelId: 'g1' },
    ]);
    expect(resumed.allExhausted).toBe(false);
    expect(resumed.chosen?.providerId).toBe('gemini');
    expect(qs.getSnapshot().totalTokensToday).toBe(200);
  });

  it('A3 TaskJournal persists and resumes interrupted tasks after simulated crash', () => {
    const dir = makeTmp();
    const store1 = new TaskJournalStore(dir);
    const entry = store1.create({
      id: 'job_crash_1',
      goal: 'Create PPT on Solar Energy',
      definitionOfDone: 'notes.md and deck.pptx written',
      profileId: 'researcher',
    });
    store1.markCheckpoint(entry, 'gathered_sources', 2);

    // Simulate process restart with new store instance
    const store2 = new TaskJournalStore(dir);
    const resumable = store2.findResumable();
    expect(resumable).toHaveLength(1);
    expect(resumable[0]?.id).toBe('job_crash_1');
    expect(resumable[0]?.currentStep).toBe(2);
    expect(resumable[0]?.completedCheckpoints).toContain('gathered_sources');

    store2.finalize(resumable[0]!, 'completed', {
      done: ['Gathered sources'],
      notDone: [],
      why: 'Completed all checkpoints',
      whatITried: ['web_search', 'read_page'],
    });
    expect(store2.findResumable()).toHaveLength(0);
  });

  it('A4 AgentRuntime enforces profile tool allowlists and orchestrator routes correctly', async () => {
    const profiles = loadAgentProfiles();
    expect(profiles.size).toBe(4);
    const registry = createDefaultToolRegistry();
    const runtime = new AgentRuntime(profiles, registry);

    expect(orchestrateProfile('close notepad')).toBe('operator');
    expect(orchestrateProfile('help me fill passport form on passportindia.gov.in')).toBe('navigator');
    expect(orchestrateProfile('research solar power for a 5 slide ppt')).toBe('researcher');
    expect(orchestrateProfile('fix the error in failing test')).toBe('coder');

    const researcher = runtime.selectProfile('make a ppt');
    const blocked = await runtime.invokeTool(researcher, 'force_close', { name: 'notepad' }, {
      approvedFolders: [],
      signal: new AbortController().signal,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.blocked).toBe(true);
  });

  it('A6 Executor runs valid plan with ZERO model calls and ONE patch call per failure', async () => {
    const dir = makeTmp();
    const okPath = path.join(dir, 'ok.txt');
    const calls: string[] = [];
    const onPatch = vi.fn(async () => [
      { op: 'tool' as const, tool: 'open_app', args: { name: 'calc' }, onFailure: 'abort' as const },
    ]);

    const res = await runExecutionPlan(
      {
        goal: 'Test zero-token execution',
        steps: [
          { op: 'set_var', key: 'target', value: 'notepad' },
          { op: 'tool', tool: 'open_app', args: { name: '{{target}}' }, onFailure: 'patch' },
          { op: 'tool', tool: 'file_write', args: { filePath: okPath, content: 'hi' }, onFailure: 'patch' },
        ],
      },
      {
        allowedTools: new Set(['open_app', 'file_write']),
        approvedFolders: [dir],
        signal: new AbortController().signal,
        runTool: async (tool, args) => {
          calls.push(`${tool}:${JSON.stringify(args)}`);
          return { ok: true, message: 'ok' };
        },
        checkWatcher: async () => true,
        onPatchNeeded: onPatch,
      },
    );
    expect(res.ok).toBe(true);
    expect(res.modelPatchCalls).toBe(0);
    expect(onPatch).not.toHaveBeenCalled();
    expect(calls[0]).toContain('notepad');

    // Now fail one step -> expect exactly 1 patch call and successful recovery
    let attempt = 0;
    const patched = await runExecutionPlan(
      {
        goal: 'Patch on failure',
        steps: [{ op: 'tool', tool: 'open_app', args: { name: 'missing' }, onFailure: 'patch' }],
      },
      {
        allowedTools: new Set(['open_app']),
        approvedFolders: [dir],
        signal: new AbortController().signal,
        runTool: async (tool) => {
          attempt++;
          if (attempt === 1) return { ok: false, message: 'not found' };
          return { ok: true, message: `recovered ${tool}` };
        },
        checkWatcher: async () => true,
        onPatchNeeded: onPatch,
      },
    );
    expect(patched.ok).toBe(true);
    expect(patched.modelPatchCalls).toBe(1);
    expect(onPatch).toHaveBeenCalledTimes(1);
  });

  it('A6 validatePlan rejects unknown tools and paths outside approved folders', () => {
    const dir = makeTmp();
    expect(() =>
      validatePlan(
        { goal: 'bad tool', steps: [{ op: 'tool', tool: 'eval_js', args: {} }] },
        new Set(['open_app']),
        [dir],
      ),
    ).toThrow(/Disallowed or unknown tool/i);

    expect(() =>
      validatePlan(
        {
          goal: 'bad path',
          steps: [{ op: 'tool', tool: 'file_write', args: { filePath: 'C:\\Windows\\evil.txt' } }],
        },
        new Set(['file_write']),
        [dir],
      ),
    ).toThrow(/outside approved folders/i);
  });

  it('A6 Executor aborts in <500 ms', async () => {
    const controller = new AbortController();
    const start = Date.now();
    setTimeout(() => controller.abort(), 30);
    const res = await runExecutionPlan(
      {
        goal: 'Long wait',
        steps: [
          {
            op: 'wait_for',
            condition: { kind: 'window_appears', titleContains: 'NeverAppears' },
            timeoutMs: 10000,
            pollMs: 50,
          },
        ],
      },
      {
        allowedTools: new Set(),
        approvedFolders: [],
        signal: controller.signal,
        runTool: async () => ({ ok: true, message: 'ok' }),
        checkWatcher: async () => false,
      },
    );
    expect(res.aborted).toBe(true);
    expect(Date.now() - start).toBeLessThan(500);
  });
});
