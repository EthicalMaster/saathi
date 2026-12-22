import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';
import { WorkspaceHub } from '../../src/main/services/workspaceHub';
import type { AgentProfileId } from '../../src/shared/types';

const dirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'saathi-s1-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('Stage 1 WorkspaceHub wiring & per-profile integration', () => {
  function setup() {
    const dir = makeTmp();
    let cfg = getDefaultConfig();
    cfg = { ...cfg, allowMockProvider: true, approvedFolders: [dir] };
    const calls: Array<{ command: string; profileId: AgentProfileId }> = [];
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', new MockAdapter()]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const hub = new WorkspaceHub({
      dataDir: dir,
      getConfig: () => cfg,
      updateConfig: (patch) => {
        cfg = { ...cfg, ...patch };
        return cfg;
      },
      router,
      runAgentCommand: async (command, profileId) => {
        calls.push({ command, profileId });
        return {
          id: `t_${calls.length}`,
          command,
          status: 'completed',
          summary: `Handled by ${profileId}`,
          steps: 1,
          driverMode: 'Mock',
          executionPath: 'fast',
          profileId,
          verdict: 'Done (Mock)',
          startedAt: new Date().toISOString(),
          endedAt: new Date().toISOString(),
        };
      },
      executeTool: async (tool, args) => ({ ok: true, message: `${tool}:${JSON.stringify(args)}` }),
    });
    return { dir, hub, calls };
  }

  it('routes all 4 profiles through orchestrateCommand and writes task journals', async () => {
    const { hub, calls } = setup();
    const cases: Array<[string, AgentProfileId]> = [
      ['open notepad', 'operator'],
      ['help with passportindia.gov.in form', 'navigator'],
      ['research solar energy for 5 slide ppt', 'researcher'],
      ['fix the error in failing test', 'coder'],
    ];

    for (const [cmd, expectedProfile] of cases) {
      const res = await hub.orchestrateCommand(cmd);
      expect(res.profileId).toBe(expectedProfile);
      expect(res.report?.done.length).toBeGreaterThan(0);
    }

    expect(calls.map((c) => c.profileId)).toEqual(['operator', 'navigator', 'researcher', 'coder']);
    expect(hub.listJournals()).toHaveLength(4);
    expect(hub.listAgents()).toHaveLength(4);
  });

  it('wires Capabilities toggle, Routines, Workspaces, Memory (off by default), Sikhao, Research, Navigator, Coder', async () => {
    const { dir, hub } = setup();

    // Capabilities toggle + "what can you do?"
    const caps = hub.toggleCapability('sleep_pc', false);
    expect(caps.find((c) => c.name === 'sleep_pc')?.enabled).toBe(false);
    const what = await hub.orchestrateCommand('what can you do?');
    expect(what.verdict).toContain('Capabilities');

    // Routines + trigger phrase zero-token replay
    const rtns = hub.saveRoutine('Morning Setup', 'good morning', 'Open apps', ['notepad']);
    expect(rtns).toHaveLength(1);
    const runRes = await hub.orchestrateCommand('good morning');
    expect(runRes.executionPath).toBe('plan');

    // Memory defaults off, enables cleanly, searches, deletes all
    expect(hub.getMemoryState().enabled).toBe(false);
    hub.setMemoryEnabled(true);
    await hub.orchestrateCommand('open notepad');
    expect(hub.searchMemory('notepad').length).toBeGreaterThanOrEqual(1);
    expect((await hub.deleteAllMemory()).entryCount).toBe(0);

    // Sikhao start/stop
    expect(hub.startSikhao().recording).toBe(true);
    hub.sikhao.record({ kind: 'open_app', controlName: 'notepad' });
    const saved = hub.stopSikhao('Open NP', 'open np');
    expect(saved?.stepCount).toBe(1);

    // Research output
    const outDir = path.join(dir, 'deck');
    const deck = await hub.runResearch({ topic: 'AI Safety', slideCount: 4, outputDir: outDir });
    expect(deck.ok).toBe(true);
    expect(fs.existsSync(deck.pptxPath)).toBe(true);

    // Navigator trust & form preview
    const nav = hub.analyzeGovPage(
      'https://aadhaar-apply-online.com',
      '<label for="otp">OTP</label><input id="otp" type="text" />',
    );
    expect(nav.trust.level).toBe('danger');
    expect(nav.neverAutoSubmit).toBe(true);
    expect(nav.fields[0]?.action).toBe('user_must_enter');

    // Coder checkpoint & browser status
    const ws = path.join(dir, 'sample-repo');
    fs.mkdirSync(ws, { recursive: true });
    fs.writeFileSync(path.join(ws, 'app.py'), 'print(1)\n', 'utf8');
    const coderRes = await hub.runCoderTask({ workspaceDir: ws, bugDescription: 'smoke' });
    expect(coderRes.ok).toBe(true);
    expect(coderRes.checkpointRef).toBeTruthy();
    expect(hub.getBrowserStatus().channel).toBe('msedge');
  });
});
