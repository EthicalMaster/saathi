import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppConfig } from '../../shared/schemas';
import type {
  AgentProfileDescriptor,
  AgentProfileId,
  BrowserStatusView,
  CapabilityDescriptor,
  CoderRequest,
  CoderResultView,
  MemorySearchHitView,
  MemoryStateView,
  NavigatorAnalysisView,
  ResearchRequest,
  ResearchResultView,
  RoutineView,
  SikhaoStatusView,
  TaskJournalView,
  TaskSummary,
} from '../../shared/types';
import { CoderService } from '../coder/coderService';
import {
  buildFormPreviewTable,
  checkOfficialDomainTrust,
  detectSimpleLanguage,
  extractFormFieldsFromHtml,
} from '../navigator/safety';
import { buildResearchArtifacts } from '../researcher/deckBuilder';
import { buildWriterDraft, createXlsxWorkbook } from '../office/tableBuilder';
import { AgentRuntime } from '../runtime/agentRuntime';
import type { ProviderRouter } from '../providers/router';
import { SessionContextStore, understandByRules } from '../agent/understand';
import { matchMemoryVoiceCommand, MemoryTierStore } from '../memory/tiers';
import { LatencyTracker } from './latency';
import { presentFailure } from './presentation';
import {
  createDefaultToolRegistry,
  loadAgentProfiles,
  type AgentProfile,
  type ToolRegistry,
} from '../tools/registry';
import { runExecutionPlan, type ExecutionPlan } from './executor';
import { SandboxedFileService } from './fileSandbox';
import { LocalMemoryService } from './memory';
import { PerceptionService } from './perception';
import { QuotaScheduler } from './quotaScheduler';
import { SikhaoRecorder } from './sikhao';
import { TaskJournalStore } from './taskJournal';
import { RoutineStore } from './utilities';

export function getDefaultApprovedFolders(): string[] {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Desktop'),
    path.join(home, 'Documents'),
    path.join(home, 'Downloads'),
    path.join(home, 'Documents', 'Saathi', 'scratch'),
  ];
  return candidates;
}

export interface WorkspaceHubOptions {
  dataDir: string;
  getConfig: () => AppConfig;
  updateConfig: (patch: Partial<AppConfig>) => AppConfig;
  router: ProviderRouter;
  runAgentCommand: (command: string, profileId: AgentProfileId) => Promise<TaskSummary>;
  executeTool?: (toolName: string, args: Record<string, unknown>) => Promise<{ ok: boolean; message: string }>;
  agentsDir?: string;
}

/**
 * Central Phase 3 hub wiring Phase 2 services (ToolRegistry, AgentRuntime, Perception,
 * QuotaScheduler, TaskJournal, Routines, Workspaces, Memory, Sikhao, Researcher,
 * Navigator, Coder) into one testable facade used by IPC handlers and integration tests.
 */
export class WorkspaceHub {
  readonly profiles: Map<AgentProfileId, AgentProfile>;
  readonly registry: ToolRegistry;
  readonly runtime: AgentRuntime;
  readonly perception: PerceptionService;
  readonly quota: QuotaScheduler;
  readonly journals: TaskJournalStore;
  readonly routines: RoutineStore;
  readonly memory: LocalMemoryService;
  readonly memoryTiers: MemoryTierStore;
  readonly latency: LatencyTracker;
  readonly sikhao: SikhaoRecorder;
  readonly sessionContext: SessionContextStore;
  readonly browserProfileDir: string;

  constructor(private readonly opts: WorkspaceHubOptions) {
    this.profiles = loadAgentProfiles(opts.agentsDir);
    this.registry = createDefaultToolRegistry();
    this.runtime = new AgentRuntime(this.profiles, this.registry);
    this.perception = new PerceptionService();
    this.quota = new QuotaScheduler({ dataDir: opts.dataDir });
    this.journals = new TaskJournalStore(opts.dataDir);
    this.routines = new RoutineStore(opts.dataDir);
    this.memory = new LocalMemoryService(path.join(opts.dataDir, 'memory.json'), {
      enabled: opts.getConfig().memoryEnabled,
    });
    this.memoryTiers = new MemoryTierStore(opts.dataDir);
    this.latency = new LatencyTracker();
    this.sikhao = new SikhaoRecorder();
    this.sessionContext = new SessionContextStore();
    this.browserProfileDir = path.join(opts.dataDir, 'browser-profile');
  }

  getApprovedFolders(): string[] {
    const cfg = this.opts.getConfig();
    return cfg.approvedFolders.length > 0 ? cfg.approvedFolders : getDefaultApprovedFolders();
  }

  setApprovedFolders(folders: string[]): string[] {
    const cleaned = [...new Set(folders.map((f) => path.resolve(f.trim())).filter(Boolean))];
    this.opts.updateConfig({ approvedFolders: cleaned });
    return cleaned;
  }

  getFileSandbox(): SandboxedFileService {
    return new SandboxedFileService({ approvedFolders: this.getApprovedFolders() });
  }

  getCoderService(): CoderService {
    return new CoderService(this.getApprovedFolders());
  }

  listAgents(): AgentProfileDescriptor[] {
    return [...this.profiles.values()].map((p) => ({
      id: p.id,
      name: p.name,
      systemPrompt: p.systemPrompt,
      allowedTools: [...p.allowedTools],
      budgets: { ...p.budgets },
      preferredModelTier: p.preferredModelTier,
      perceptionLevels: [...p.perceptionLevels],
    }));
  }

  listCapabilities(): CapabilityDescriptor[] {
    return this.registry.listAll().map((c) => ({
      name: c.name,
      description: c.description,
      riskLevel: c.riskLevel,
      examples: [...c.examples],
      platforms: [...c.platforms],
      enabled: c.enabled,
    }));
  }

  toggleCapability(name: string, enabled: boolean): CapabilityDescriptor[] {
    this.registry.setEnabled(name, enabled);
    return this.listCapabilities();
  }

  listRoutines(): RoutineView[] {
    return this.routines.list().map((r) => ({
      id: r.id,
      name: r.name,
      triggerPhrase: r.triggerPhrase,
      stepCount: r.plan.steps.length,
      goal: r.plan.goal,
      createdAt: r.createdAt,
    }));
  }

  saveRoutine(
    name: string,
    triggerPhrase: string,
    goal: string,
    commands: string[],
  ): RoutineView[] {
    const plan: ExecutionPlan = {
      goal,
      maxWallTimeMs: 120000,
      steps: commands.map((cmd) => ({
        op: 'tool',
        tool: 'open_app',
        args: { name: cmd },
        onFailure: 'patch',
      })),
    };
    this.routines.save(name, triggerPhrase, plan);
    return this.listRoutines();
  }

  deleteRoutine(id: string): RoutineView[] {
    this.routines.remove(id);
    return this.listRoutines();
  }

  async runRoutine(id: string): Promise<TaskSummary> {
    const routine = this.routines.list().find((r) => r.id === id);
    if (!routine) {
      return {
        id: `rtn_missing_${Date.now()}`,
        command: id,
        status: 'failed',
        summary: `Routine "${id}" not found.`,
        steps: 0,
        driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
        executionPath: 'plan',
        profileId: 'operator',
        verdict: 'Failed',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
    }
    const profile = this.runtime.selectProfile(routine.name, 'operator');
    const startedAt = new Date().toISOString();
    const res = await runExecutionPlan(routine.plan, {
      allowedTools: new Set(profile.allowedTools),
      approvedFolders: this.getApprovedFolders(),
      signal: new AbortController().signal,
      runTool: async (tool, args) => {
        if (this.opts.executeTool) return this.opts.executeTool(tool, args);
        return this.runtime.invokeTool(profile, tool, args, {
          approvedFolders: this.getApprovedFolders(),
          signal: new AbortController().signal,
        });
      },
      checkWatcher: async () => true,
    });
    return {
      id: `rtn_run_${Date.now()}`,
      command: routine.name,
      status: res.ok ? 'completed' : 'failed',
      summary: res.ok ? `Routine "${routine.name}" completed.` : res.error ?? 'Routine failed',
      steps: res.stepsExecuted,
      driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
      executionPath: 'plan',
      profileId: 'operator',
      verdict: res.ok ? 'Done (Plan)' : 'Failed',
      startedAt,
      endedAt: new Date().toISOString(),
    };
  }

  getMemoryState(): MemoryStateView {
    const cfg = this.memory.getConfig();
    return {
      enabled: cfg.enabled,
      entryCount: this.memory.listEntries().length,
      retentionDays: cfg.retentionDays,
      maxBytes: cfg.maxBytes,
      excludedDomains: cfg.excludedDomains,
      excludedApps: cfg.excludedApps,
    };
  }

  setMemoryEnabled(enabled: boolean): MemoryStateView {
    this.memory.updateConfig({ enabled });
    this.opts.updateConfig({ memoryEnabled: enabled });
    return this.getMemoryState();
  }

  searchMemory(query: string): MemorySearchHitView[] {
    return this.memory.search(query, 10).map((hit) => ({
      id: hit.entry.id,
      title: hit.entry.title,
      source: hit.source,
      snippet: hit.entry.snippet,
      score: Number(hit.score.toFixed(3)),
      createdAt: hit.entry.createdAt,
    }));
  }

  async deleteAllMemory(): Promise<MemoryStateView> {
    await this.memory.deleteAll();
    return this.getMemoryState();
  }

  listJournals(): TaskJournalView[] {
    const dir = path.join(this.opts.dataDir, 'journals');
    if (!fs.existsSync(dir)) return [];
    const items: TaskJournalView[] = [];
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      const entry = this.journals.load(path.basename(file, '.json'));
      if (!entry) continue;
      items.push({
        id: entry.id,
        goal: entry.goal,
        definitionOfDone: entry.definitionOfDone,
        profileId: (entry.profileId as AgentProfileId) ?? 'operator',
        status: entry.status === 'crashed' ? 'paused_quota' : entry.status,
        currentStep: entry.currentStep,
        completedCheckpoints: [...entry.completedCheckpoints],
        resumeAfterIso: entry.pauseUntil,
        report: entry.report,
        updatedAt: entry.updatedAt,
      });
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async resumeJournal(id: string): Promise<TaskSummary> {
    const entry = this.journals.load(id);
    if (!entry) {
      return {
        id,
        command: `Resume ${id}`,
        status: 'failed',
        summary: `Task journal "${id}" not found.`,
        steps: 0,
        driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
        verdict: 'Failed',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
    }
    return this.orchestrateCommand(entry.goal, entry.profileId as AgentProfileId);
  }

  getSikhaoStatus(): SikhaoStatusView {
    return { recording: this.sikhao.isRecording(), actionCount: this.sikhao.getActions().length };
  }

  startSikhao(): SikhaoStatusView {
    this.sikhao.start();
    return this.getSikhaoStatus();
  }

  stopSikhao(goal?: string, triggerPhrase?: string): RoutineView | null {
    const plan = this.sikhao.stop(goal ?? 'Recorded Sikhao routine');
    if (plan.steps.length === 0) return null;
    const saved = this.routines.save(
      plan.goal,
      triggerPhrase ?? plan.goal.toLowerCase(),
      plan,
    );
    return {
      id: saved.id,
      name: saved.name,
      triggerPhrase: saved.triggerPhrase,
      stepCount: saved.plan.steps.length,
      goal: saved.plan.goal,
      createdAt: saved.createdAt,
    };
  }

  async runResearch(req: ResearchRequest): Promise<ResearchResultView> {
    const defaultDir = path.join(
      this.getApprovedFolders()[0] ?? os.tmpdir(),
      'Saathi',
      'research',
      req.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'deck',
    );
    const outputDir = req.outputDir ? path.resolve(req.outputDir) : defaultDir;
    const result = await buildResearchArtifacts({
      topic: req.topic,
      audience: req.audience ?? 'General',
      language: req.language ?? 'English',
      slideCount: Math.max(3, Math.min(req.slideCount ?? 5, 15)),
      outputDir,
      points: [
        {
          text: `Overview & context for "${req.topic}"`,
          sourceUrl: '',
          isStatistic: false,
          confidence: 'low',
        },
      ],
      images: [],
    });
    return {
      ok: true,
      outputDir: result.outputDir,
      pptxPath: result.pptxPath,
      notesPath: result.notesPath,
      sourcesPath: result.sourcesPath,
      slidesWritten: result.slidesWritten,
      warnings: result.warnings,
      message: `Created ${result.slidesWritten}-slide deck at ${result.pptxPath}`,
    };
  }

  analyzeGovPage(url: string, html?: string): NavigatorAnalysisView {
    const trust = checkOfficialDomainTrust(url);
    const content = html ?? '';
    const language = detectSimpleLanguage(content || url);
    const descriptors = content ? extractFormFieldsFromHtml(content) : [];
    const fields = buildFormPreviewTable(descriptors, {});
    return {
      url,
      language,
      trust,
      fields,
      neverAutoSubmit: true,
    };
  }

  async runCoderTask(req: CoderRequest): Promise<CoderResultView> {
    const coder = this.getCoderService();
    try {
      const checkpointRef = await coder.createGitCheckpoint(req.workspaceDir);
      const diff = await coder.getDiff(req.workspaceDir);
      return {
        ok: true,
        workspaceDir: req.workspaceDir,
        checkpointRef,
        iterations: 0,
        diff,
        message: `Checkpoint ${checkpointRef.slice(0, 7)} created for "${req.bugDescription}".`,
      };
    } catch (err) {
      return {
        ok: false,
        workspaceDir: req.workspaceDir,
        iterations: 0,
        diff: '',
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async revertCoderCheckpoint(
    workspaceDir: string,
    checkpointRef: string,
  ): Promise<{ ok: boolean; message: string }> {
    const coder = this.getCoderService();
    try {
      await coder.revertToCheckpoint(workspaceDir, checkpointRef);
      return { ok: true, message: `Reverted ${workspaceDir} to ${checkpointRef.slice(0, 7)}.` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  getBrowserStatus(): BrowserStatusView {
    return {
      ready: fs.existsSync(this.browserProfileDir),
      channel: 'msedge',
      profileDir: this.browserProfileDir,
    };
  }

  getMemoryTiersSnapshot() {
    return {
      working: this.memoryTiers.getWorking(),
      episodic: this.memoryTiers.getEpisodic(),
      semantic: this.memoryTiers.getSemantic(),
      skills: this.memoryTiers.getSkills().map((s) => ({
        id: s.id,
        intent: s.intent,
        successCount: s.successCount,
        failureCount: s.failureCount,
        lastUsedAt: s.lastUsedAt,
      })),
      goalStack: this.memoryTiers.getGoalStack().map((g) => ({
        goal: g.goal,
        profileId: g.profileId,
        pausedAt: g.pausedAt,
      })),
    };
  }

  createOfficeTable(req: {
    fileName: string;
    sheetName?: string;
    headers: string[];
    rows: Array<Array<string | number | { value: string | number; formula?: string }>>;
  }) {
    const safeName = path.basename(req.fileName.replace(/\.xlsx$/i, '')) || 'saathi-table';
    const outPath = path.join(this.getApprovedFolders()[0] ?? os.tmpdir(), 'Saathi', `${safeName}.xlsx`);
    const created = createXlsxWorkbook({
      outputPath: outPath,
      sheetName: req.sheetName,
      headers: req.headers,
      rows: req.rows,
    });
    return {
      ok: true,
      outputPath: created.outputPath,
      sizeBytes: created.sizeBytes,
      headers: created.readback.headers,
      rowCount: created.readback.rows.length,
      formulas: created.readback.formulas,
      message: `Created ${safeName}.xlsx (${created.readback.rows.length} rows, ${created.readback.formulas.length} formulas) and verified read-back.`,
    };
  }

  createWriterDraft(req: {
    purpose: string;
    recipient?: string;
    language: 'en' | 'hi' | 'hinglish';
    tone?: 'polite' | 'formal' | 'casual';
  }) {
    return buildWriterDraft(req);
  }

  /**
   * Orchestrate any typed/spoken command through Profile -> Journal -> AgentRuntime/Loop.
   */
  async orchestrateCommand(command: string, explicitProfile?: AgentProfileId): Promise<TaskSummary> {
    const tStart = performance.now();

    // Direct zero-token voice/typed memory commands ("yaad rakho", "bhool jao", "pichla kaam kya tha?")
    const memCmd = matchMemoryVoiceCommand(command, this.memoryTiers);
    if (memCmd.handled && memCmd.reply) {
      return {
        id: `mem_${Date.now()}`,
        command,
        status: 'completed',
        summary: memCmd.reply,
        steps: 1,
        driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
        executionPath: 'fast',
        profileId: 'operator',
        latencyBreakdown: { totalMs: Math.round(performance.now() - tStart) },
        verdict: 'Done (Memory)',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
    }

    // Check saved routines first for zero-token deterministic replay
    const routine = this.routines.findByPhrase(command);
    if (routine) {
      return this.runRoutine(routine.id);
    }

    // Phase 4 Stage 2: Check continuity detector & skill library
    const continuity = this.memoryTiers.detectContinuity(command);
    const matchedSkill = this.memoryTiers.findSkill(command);
    if (matchedSkill && !explicitProfile && continuity.kind === 'new') {
      const profile = this.runtime.selectProfile(command, 'operator');
      const startedAt = new Date().toISOString();
      const skillRes = await runExecutionPlan(matchedSkill.plan, {
        allowedTools: new Set(profile.allowedTools),
        approvedFolders: this.getApprovedFolders(),
        signal: new AbortController().signal,
        runTool: async (tool, args) => {
          if (this.opts.executeTool) return this.opts.executeTool(tool, args);
          return this.runtime.invokeTool(profile, tool, args, {
            approvedFolders: this.getApprovedFolders(),
            signal: new AbortController().signal,
          });
        },
        checkWatcher: async () => true,
      });
      this.memoryTiers.recordSkillOutcome(matchedSkill.id, skillRes.ok);
      if (skillRes.ok) {
        return {
          id: `sk_run_${Date.now()}`,
          command,
          status: 'completed',
          summary: `Reused skill "${matchedSkill.intent}" (0 planning tokens).`,
          steps: skillRes.stepsExecuted,
          driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
          executionPath: 'plan',
          profileId: 'operator',
          continuity: continuity.kind,
          skillReused: true,
          latencyBreakdown: { totalMs: Math.round(performance.now() - tStart) },
          verdict: 'Done (Skill)',
          startedAt,
          endedAt: new Date().toISOString(),
        };
      }
    }

    // Answer "what can you do?" directly from live ToolRegistry
    if (/^\s*(what can you do|kya kar sakte ho|capabilities|tum kya kar sakte ho)\??\s*$/i.test(command)) {
      const desc = this.registry.describeCapabilities();
      return {
        id: `caps_${Date.now()}`,
        command,
        status: 'completed',
        summary: desc,
        steps: 1,
        driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
        executionPath: 'fast',
        profileId: 'operator',
        tokensByLevel: this.perception.getTokensByLevel(),
        verdict: 'Done (Capabilities)',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
    }

    const followUp = this.sessionContext.resolveFollowUp(command);
    const effectiveCommand =
      followUp.kind === 'repeat' || followUp.kind === 'correction' ? followUp.resolved : command;

    // Stage 3 Understand step before planning/executing
    const taskSpec = understandByRules(effectiveCommand, this.sessionContext);
    if (taskSpec.ambiguity === 'high' && taskSpec.clarifying_question && !explicitProfile) {
      const q = taskSpec.clarifying_question;
      return {
        id: `ask_${Date.now()}`,
        command,
        status: 'completed',
        summary: `${q.question} (${q.options.join(' / ')})`,
        steps: 0,
        driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
        executionPath: 'fast',
        profileId: taskSpec.profile,
        assumptions: taskSpec.assumptions,
        verdict: 'Needs Clarification',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
    }

    const profileId = explicitProfile ?? taskSpec.profile;
    const journalId = `jrn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const journal = this.journals.create({
      id: journalId,
      goal: taskSpec.goal,
      definitionOfDone: taskSpec.definition_of_done.join('; '),
      profileId,
    });

    let summary: TaskSummary;
    try {
      summary = await this.opts.runAgentCommand(effectiveCommand, profileId);
    } catch (err) {
      const lang = taskSpec.language === 'hi' ? 'hi' : taskSpec.language === 'en' ? 'en' : 'hinglish';
      const shown = presentFailure(err, { language: lang, goal: taskSpec.goal });
      summary = {
        id: `err_${Date.now()}`,
        command,
        status: 'failed',
        summary: shown.message,
        steps: 0,
        driverMode: this.opts.getConfig().useMockDesktop ? 'Mock' : 'Real',
        executionPath: 'fast',
        profileId,
        report: {
          done: shown.done,
          notDone: shown.notDone,
          why: shown.nextStep,
          whatITried: [`profile:${profileId}`],
        },
        verdict: 'Stopped Safely',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      };
    }

    const totalMs = Math.round(performance.now() - tStart);
    this.latency.record('total', totalMs);
    const enriched: TaskSummary = {
      ...summary,
      profileId: summary.profileId ?? profileId,
      assumptions: summary.assumptions ?? taskSpec.assumptions,
      continuity: continuity.kind,
      latencyBreakdown: summary.latencyBreakdown ?? { totalMs },
      tokensByLevel: summary.tokensByLevel ?? this.perception.getTokensByLevel(),
      report: summary.report ?? {
        done: summary.status === 'completed' ? [summary.summary] : [],
        notDone: summary.status === 'completed' ? [] : [summary.summary],
        why: summary.verdict,
        whatITried: [`profile:${profileId}`, `path:${summary.executionPath ?? 'vision'}`],
      },
    };
    this.sessionContext.record({
      command,
      targetApp: taskSpec.target_app,
      profile: profileId,
      lastResult: enriched.summary,
    });
    this.memoryTiers.updateWorking({
      currentTask: command,
      currentProfile: profileId,
      activeApp: taskSpec.target_app ?? this.memoryTiers.getWorking().activeApp,
    });
    this.memoryTiers.recordEpisodic({
      goal: command,
      summary: enriched.summary,
      profileId,
      result: enriched.status === 'completed' ? 'completed' : enriched.status === 'aborted' ? 'aborted' : 'failed',
      artifacts: [],
      entities: { app: taskSpec.target_app ?? undefined },
    });

    this.journals.finalize(
      journal,
      enriched.status === 'completed'
        ? 'completed'
        : enriched.status === 'aborted'
          ? 'aborted'
          : 'failed',
      enriched.report!,
    );

    if (this.memory.getConfig().enabled && enriched.status === 'completed') {
      this.memory.recordEvent({
        eventType: 'task_completed',
        title: command.slice(0, 80),
        source: `task:${enriched.id}`,
        text: `${command} -> ${enriched.summary}`,
      });
      await this.memory.save();
    }

    return enriched;
  }
}
