import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { RiskLevel } from '../../shared/types';
import { AGENT_TOOLS } from '../agent/tools';

export const AgentProfileSchema = z.object({
  id: z.enum(['operator', 'navigator', 'researcher', 'coder', 'writer', 'office']),
  name: z.string().min(1),
  systemPrompt: z.string().min(1),
  allowedTools: z.array(z.string().min(1)),
  budgets: z.object({
    steps: z.number().int().positive(),
    timeMs: z.number().int().positive(),
    tokens: z.number().int().positive(),
  }),
  preferredModelTier: z.enum(['cheap', 'planner', 'vision']),
  perceptionLevels: z.array(z.number().int().min(0).max(3)),
  riskOverrides: z.record(z.string(), z.enum(['low', 'medium', 'high', 'blocked'])).default({}),
});

export type AgentProfile = z.infer<typeof AgentProfileSchema>;
export type AgentProfileId = AgentProfile['id'];

export interface ToolContext {
  approvedFolders: string[];
  signal: AbortSignal;
  profileId: AgentProfileId;
}

export interface ToolPlugin {
  name: string;
  description: string;
  jsonSchema: Record<string, unknown>;
  riskLevel: RiskLevel;
  examples: string[];
  platforms: Array<'win32' | 'darwin' | 'linux' | 'all'>;
  enabled: boolean;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<{ ok: boolean; message: string }>;
}

export class ToolRegistry {
  private readonly plugins = new Map<string, ToolPlugin>();

  register(plugin: ToolPlugin): void {
    this.plugins.set(plugin.name, plugin);
  }

  get(name: string): ToolPlugin | undefined {
    return this.plugins.get(name);
  }

  listAll(): Array<Omit<ToolPlugin, 'run'>> {
    return [...this.plugins.values()].map(({ run: _run, ...meta }) => meta);
  }

  setEnabled(name: string, enabled: boolean): boolean {
    const p = this.plugins.get(name);
    if (!p) return false;
    p.enabled = enabled;
    return true;
  }

  /**
   * Execute a tool only if it exists, is enabled, and is in the profile allowlist.
   */
  async executeForProfile(
    profile: AgentProfile,
    toolName: string,
    args: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<{ ok: boolean; message: string; blocked?: boolean }> {
    const plugin = this.plugins.get(toolName);
    if (!plugin) {
      return { ok: false, message: `Unknown tool: "${toolName}"` };
    }
    if (!plugin.enabled) {
      return { ok: false, message: `Tool "${toolName}" is disabled in Capabilities.` };
    }
    if (!profile.allowedTools.includes(toolName)) {
      return {
        ok: false,
        blocked: true,
        message: `Profile "${profile.id}" is NOT allowed to call tool "${toolName}".`,
      };
    }
    const override = profile.riskOverrides[toolName];
    if (override === 'blocked' || plugin.riskLevel === 'blocked') {
      return {
        ok: false,
        blocked: true,
        message: `Tool "${toolName}" is blocked for profile "${profile.id}".`,
      };
    }
    return plugin.run(args, ctx);
  }

  /**
   * Answer "what can you do?" directly from live registered capabilities.
   */
  describeCapabilities(): string {
    const enabled = this.listAll().filter((t) => t.enabled);
    return enabled
      .map((t) => `- ${t.name} [${t.riskLevel}]: ${t.description} (e.g. "${t.examples[0] ?? t.name}")`)
      .join('\n');
  }
}

export function loadAgentProfiles(
  agentsDir: string = path.resolve(process.cwd(), 'config', 'agents'),
): Map<AgentProfileId, AgentProfile> {
  const map = new Map<AgentProfileId, AgentProfile>();
  if (!fs.existsSync(agentsDir)) return map;
  for (const file of fs.readdirSync(agentsDir)) {
    if (!file.endsWith('.json')) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(agentsDir, file), 'utf8')) as unknown;
    const profile = AgentProfileSchema.parse(raw);
    map.set(profile.id, profile);
  }
  return map;
}

const TOOL_EXAMPLES: Record<string, string[]> = {
  open_app: ['open notepad', 'calculator kholo'],
  close_app: ['close youtube', 'notepad band karo'],
  close_window: ['close window', 'band karo'],
  force_close: ['force close notepad'],
  minimize_window: ['minimize chrome', 'sab kuch minimize karo'],
  maximize_window: ['maximize edge'],
  show_desktop: ['show desktop', 'desktop dikhao'],
  new_tab: ['new tab', 'naya tab kholo'],
  close_tab: ['chrome ka tab band karo', 'close tab'],
  youtube_search_play: ['youtube pe lofi chalao', 'search lofi music on youtube'],
  web_search: ['search typescript on google'],
  volume_up: ['volume badhao', 'awaz badhao'],
  volume_down: ['volume kam karo', 'awaz kam'],
  volume_mute: ['mute', 'awaz band karo'],
  media_control: ['pause', 'next song'],
  open_settings: ['open wifi settings', 'bluetooth settings kholo'],
  open_folder: ['open downloads folder'],
  set_timer: ['set a timer for 2 minutes'],
  lock_screen: ['lock screen'],
  sleep_pc: ['sleep pc'],
};

const TOOL_RISK: Record<string, RiskLevel> = {
  force_close: 'high',
  lock_screen: 'high',
  sleep_pc: 'high',
  file_delete_recycle: 'high',
  browser_fill: 'high',
  coder_run_command: 'medium',
  close_window: 'medium',
  close_app: 'medium',
};

export function createDefaultToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  for (const t of AGENT_TOOLS) {
    registry.register({
      name: t.name,
      description: t.description,
      jsonSchema: t.parameters,
      riskLevel: TOOL_RISK[t.name] ?? 'low',
      examples: TOOL_EXAMPLES[t.name] ?? [t.name.replace(/_/g, ' ')],
      platforms: ['all'],
      enabled: true,
      run: async () => ({ ok: true, message: `Executed ${t.name}` }),
    });
  }
  return registry;
}

/**
 * Orchestrator: route a user command to one of the 4 configured agent profiles.
 */
export function orchestrateProfile(command: string): AgentProfileId {
  const lower = command.toLowerCase();
  if (
    /\b(ppt|pptx|presentation|slides?|deck|research|sources?|citations?|report\s+on)\b/i.test(lower)
  ) {
    return 'researcher';
  }
  if (
    /\b(\.gov\.in|\.nic\.in|passport|driving\s+licen[cs]e|pan\s+card|aadhaar|income\s+tax|gst|ration\s+card|scholarship|epfo|digilocker|gov\s+form|sarkari)\b/i.test(
      lower,
    )
  ) {
    return 'navigator';
  }
  if (
    /\b(fix\s+the\s+error|failing\s+test|bug\s+in|refactor|patch\s+file|run\s+tests|run\s+build|npm\s+test|pytest|typescript\s+error|compile\s+error)\b/i.test(
      lower,
    )
  ) {
    return 'coder';
  }
  if (
    /\b(draft|rewrite|translate|summarise|summarize|email\s+reply|message\s+draft|cover\s+letter)\b/i.test(
      lower,
    )
  ) {
    return 'writer';
  }
  if (/\b(excel|xlsx|spreadsheet|formula|docx|word\s+doc|mail\s+merge|pivot\s+table)\b/i.test(lower)) {
    return 'office';
  }
  return 'operator';
}
