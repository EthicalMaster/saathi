import type { AgentProfile, AgentProfileId, ToolContext, ToolRegistry } from '../tools/registry';
import { orchestrateProfile } from '../tools/registry';

/**
 * Shared AgentRuntime enforcing profile allowlists, budgets, and risk overrides.
 * Agents are configuration (`config/agents/*.json`), never separate classes.
 */
export class AgentRuntime {
  constructor(
    private readonly profiles: Map<AgentProfileId, AgentProfile>,
    private readonly registry: ToolRegistry,
  ) {}

  selectProfile(command: string, explicitId?: AgentProfileId): AgentProfile {
    const id = explicitId ?? orchestrateProfile(command);
    const profile = this.profiles.get(id) ?? this.profiles.get('operator');
    if (!profile) {
      throw new Error(`Agent profile "${id}" not found and no fallback operator profile loaded.`);
    }
    return profile;
  }

  async invokeTool(
    profile: AgentProfile,
    toolName: string,
    args: Record<string, unknown>,
    ctx: Omit<ToolContext, 'profileId'>,
  ): Promise<{ ok: boolean; message: string; blocked?: boolean }> {
    return this.registry.executeForProfile(profile, toolName, args, {
      ...ctx,
      profileId: profile.id,
    });
  }
}
