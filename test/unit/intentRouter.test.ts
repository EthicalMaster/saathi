import { describe, expect, it, vi } from 'vitest';
import { classifyIntentWithRouter, matchRuleIntent } from '../../src/main/agent/intentRouter';
import { AgentLoop } from '../../src/main/agent/loop';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { MockAdapter } from '../../src/main/providers/adapters/mock';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ProviderAdapter, ProviderId } from '../../src/main/providers/types';

describe('Intent Router (fast path EN/HI/Hinglish)', () => {
  it.each([
    ['open youtube', 'open_app'],
    ['youtube kholo', 'open_app'],
    ['close youtube', 'close_app'],
    ['youtube band karo', 'close_app'],
    ['close window', 'close_window'],
    ['force close notepad', 'force_close'],
    ['minimize notepad', 'minimize_window'],
    ['maximize edge', 'maximize_window'],
    ['restore notepad', 'restore_window'],
    ['snap chrome left', 'snap_window'],
    ['show desktop', 'show_desktop'],
    ['switch window', 'switch_window'],
    ['list running apps', 'list_running_apps'],
    ['new tab', 'new_tab'],
    ['close tab', 'close_tab'],
    ['tab band karo', 'close_tab'],
    ['next tab', 'next_tab'],
    ['previous tab', 'prev_tab'],
    ['reload page', 'reload_tab'],
    ['go back', 'browser_back'],
    ['go forward', 'browser_forward'],
    ['focus address bar', 'focus_address_bar'],
    ['open chrome and search lofi music on youtube', 'youtube_search_play'],
    ['search rust tutorials on duckduckgo', 'web_search'],
    ['volume up', 'volume_up'],
    ['awaz kam', 'volume_down'],
    ['set volume to 40', 'volume_set'],
    ['mute', 'volume_mute'],
    ['pause', 'media_control'],
    ['next song', 'media_control'],
    ['brightness 60', 'brightness_set'],
    ['open wifi settings', 'open_settings'],
    ['bluetooth settings kholo', 'open_settings'],
    ['open downloads folder', 'open_folder'],
    ['set a timer for 2 minutes', 'set_timer'],
    ['take a screenshot', 'screenshot'],
    ['read clipboard', 'read_clipboard'],
    ['lock screen', 'lock_screen'],
    ['sleep pc', 'sleep_pc'],
    ['नया टैब', 'new_tab'],
    ['सेटिंग्स खोलो', 'open_settings'],
  ])('matches "%s" -> %s', (command, expectedTool) => {
    const match = matchRuleIntent(command);
    expect(match?.tool.name).toBe(expectedTool);
    expect(match?.source).toBe('rules');
  });

  it('falls through multi-step UI commands to the vision loop', () => {
    expect(matchRuleIntent('open notepad and type hello from saathi')).toBeNull();
    expect(matchRuleIntent('calculator kholo aur 25 guna 4 karo')).toBeNull();
    expect(matchRuleIntent('Notepad kholo aur likho: kal meeting 10 baje hai')).toBeNull();
  });

  it('runs fast-path intents directly with ZERO screenshots and records executionPath="fast"', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('youtube');
    const shotSpy = vi.spyOn(driver, 'screenshot');

    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', new MockAdapter()]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const loop = new AgentLoop({ router, driver, getConfig: () => cfg });

    const summary = await loop.run('close youtube');
    expect(summary.status).toBe('completed');
    expect(summary.executionPath).toBe('fast');
    expect(summary.intentName).toBe('close_app');
    expect(summary.steps).toBe(1);
    expect(shotSpy).not.toHaveBeenCalled();
  });

  it('stops and asks user on unsaved-changes dialog during fast-path close', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('notepad');
    driver.setSimulateUnsavedDialog(true);

    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', new MockAdapter()]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const loop = new AgentLoop({ router, driver, getConfig: () => cfg });

    const summary = await loop.run('close notepad');
    expect(summary.status).toBe('failed');
    expect(summary.executionPath).toBe('fast');
    expect(summary.verdict).toBe('Needs User (Mock)');
    expect((await driver.listWindows()).some((w) => w.title === 'Notepad')).toBe(true);
  });

  it('supports cheap text-only LLM classifier fallback when rules return null', async () => {
    const mock = new MockAdapter({
      chatHandler: async (req) => ({
        text: JSON.stringify({
          useVision: false,
          intentName: 'volume_mute',
          tool: { name: 'volume_mute', args: {} },
        }),
        toolCalls: [],
        finishReason: 'stop',
        model: req.model,
        providerId: 'mock',
      }),
    });
    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', mock]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const match = await classifyIntentWithRouter('bahut shor ho raha hai chup karao', router);
    expect(match?.source).toBe('llm');
    expect(match?.tool.name).toBe('volume_mute');
  });
});
