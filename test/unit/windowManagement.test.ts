import { describe, expect, it } from 'vitest';
import { AgentLoop } from '../../src/main/agent/loop';
import { classifyRisk } from '../../src/main/agent/risk';
import { getDefaultConfig } from '../../src/main/config/store';
import { resolveCloseTargets } from '../../src/main/desktop/apps';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';
import { SafetyConfigSchema } from '../../src/shared/schemas';

describe('Window & App Management', () => {
  it('resolves close targets for aliases including browsers and web apps', () => {
    expect(resolveCloseTargets('youtube').titleHints).toContain('youtube');
    expect(resolveCloseTargets('calculator').processNames).toContain('calculatorapp');
    expect(resolveCloseTargets('chrome').processNames).toContain('chrome');
    expect(resolveCloseTargets('edge').processNames).toContain('msedge');
  });

  it('closes windows gracefully, supports min/max/restore/snap/show_desktop/switch/list_running_apps', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');
    await driver.openApp('calculator');

    const apps = await driver.listRunningApps();
    expect(apps.some((a) => a.processName === 'notepad.exe')).toBe(true);

    expect((await driver.minimizeWindow('Notepad')).ok).toBe(true);
    expect((await driver.listWindows()).find((w) => w.title === 'Notepad')?.state).toBe('minimized');

    expect((await driver.maximizeWindow('Notepad')).ok).toBe(true);
    expect((await driver.listWindows()).find((w) => w.title === 'Notepad')?.state).toBe('maximized');

    expect((await driver.restoreWindow('Notepad')).ok).toBe(true);
    expect((await driver.listWindows()).find((w) => w.title === 'Notepad')?.state).toBe('normal');

    expect((await driver.snapWindow('left', 'Notepad')).ok).toBe(true);
    expect((await driver.listWindows()).find((w) => w.title === 'Notepad')?.bounds?.width).toBe(960);

    expect((await driver.switchWindow('next')).ok).toBe(true);
    expect((await driver.showDesktop()).ok).toBe(true);

    expect((await driver.closeApp('notepad')).ok).toBe(true);
    expect((await driver.listWindows()).some((w) => w.title === 'Notepad')).toBe(false);
  });

  it('stops and asks the user when an unsaved-changes dialog appears during graceful close', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');
    driver.setSimulateUnsavedDialog(true);

    const res = await driver.closeWindow('Notepad');
    expect(res.ok).toBe(false);
    expect(res.needsUserConfirmation).toBe(true);
    expect(res.message).toMatch(/unsaved/i);
    // Window must remain open — never auto-click Don't Save
    expect((await driver.listWindows()).some((w) => w.title === 'Notepad')).toBe(true);
  });

  it('always requires confirmation for force_close even in hands-free mode', () => {
    const safety = SafetyConfigSchema.parse({
      mode: 'hands-free',
      whitelistedClasses: ['force_close'],
    });
    const r = classifyRisk({ name: 'force_close', args: { name: 'notepad' } }, safety);
    expect(r.requiresConfirmation).toBe(true);
    expect(r.actionClass).toBe('force_close');
    expect(r.level).toBe('high');
  });

  it('includes active window and open windows list in every AgentLoop observation', async () => {
    let sawOpenWindows = false;
    const mock = new MockAdapter({
      chatHandler: (req) => {
        const text = JSON.stringify(req.messages);
        sawOpenWindows = text.includes('[Open Windows]:') && text.includes('Notepad');
        return {
          text: 'Done',
          toolCalls: [{ id: 'f1', name: 'finish', args: { summary: 'checked', success: true } }],
          finishReason: 'tool_calls',
          model: req.model,
          providerId: 'mock',
        };
      },
    });
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');

    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', mock]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const loop = new AgentLoop({ router, driver, getConfig: () => cfg });
    await loop.run('check windows');
    expect(sawOpenWindows).toBe(true);
  });
});
