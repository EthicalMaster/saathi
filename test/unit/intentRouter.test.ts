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
    ['youtube बन करो', 'close_app'],
    ['youtube बंद करो', 'close_app'],
    ['scroll down', 'scroll'],
    ['scroll up', 'scroll'],
    ['स्क्रोल करो', 'scroll'],
    ['ऊपर स्क्रोल करो', 'scroll'],
    ['open dashboard', 'open_zyp_dashboard'],
    ['dashboard kholo', 'open_zyp_dashboard'],
    ['open youtube and search lofi music', 'youtube_search_play'],
    ['IITM ki official website kholo', 'web_search'],
    ['open website official IIT madras website', 'web_search'],
    ['okay zyp open chrome and search for best pc games of year 2026', 'web_search'],
  ])('matches "%s" -> %s', (command, expectedIntentOrTool) => {
    const match = matchRuleIntent(command);
    expect(match?.intentName === expectedIntentOrTool || match?.tool.name === expectedIntentOrTool).toBe(true);
    expect(match?.source).toBe('rules');
  });

  it('cleans website queries and keeps Devanagari/Hinglish scroll direction accurate', () => {
    const iitm = matchRuleIntent('IITM ki official website kholo');
    expect(iitm?.tool.name).toBe('web_search');
    if (iitm?.tool.name === 'web_search') {
      expect(iitm.tool.args.query).toBe('IITM official website');
    }

    const iitMadras = matchRuleIntent('open website official IIT madras website');
    expect(iitMadras?.tool.name).toBe('web_search');
    if (iitMadras?.tool.name === 'web_search') {
      expect(iitMadras.tool.args.query).toBe('official IIT madras website');
    }

    const down = matchRuleIntent('स्क्रोल करो');
    expect(down?.tool.name).toBe('scroll');
    if (down?.tool.name === 'scroll') expect(down.tool.args.direction).toBe('down');

    const up = matchRuleIntent('ऊपर स्क्रोल करो');
    expect(up?.tool.name).toBe('scroll');
    if (up?.tool.name === 'scroll') expect(up.tool.args.direction).toBe('up');
  });

  it('falls through multi-step UI, click/login web flows, and install commands to vision loop', () => {
    expect(matchRuleIntent('open notepad and type hello from zyp')).toBeNull();
    expect(matchRuleIntent('calculator kholo aur 25 guna 4 karo')).toBeNull();
    expect(matchRuleIntent('Notepad kholo aur likho: kal meeting 10 baje hai')).toBeNull();
    expect(matchRuleIntent('Google me jakar IITM ki official website click karo or Login page open karo')).toBeNull();
    expect(matchRuleIntent('install spotify')).toBeNull();
  });

  it('handles conversational remarks with chat reply and ZERO screenshots', async () => {
    const driver = new MockDesktopDriver();
    const shotSpy = vi.spyOn(driver, 'screenshot');
    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', new MockAdapter()]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const loop = new AgentLoop({ router, driver, getConfig: () => cfg });

    const hi = matchRuleIntent('नमस्ते');
    expect(hi?.kind).toBe('chat');
    expect(hi?.reply).toMatch(/नमस्ते/);

    const summary = await loop.run('Amazing.');
    expect(summary.status).toBe('completed');
    expect(summary.executionPath).toBe('fast');
    expect(summary.verdict).toBe('Done (Chat)');
    expect(summary.steps).toBe(0);
    expect(shotSpy).not.toHaveBeenCalled();
  });

  it('routes open dashboard to internal Zyp UI handler with ZERO screenshots', async () => {
    const driver = new MockDesktopDriver();
    const shotSpy = vi.spyOn(driver, 'screenshot');
    const uiSpy = vi.fn(() => ({ ok: true, message: 'Opened Zyp Dashboard.' }));
    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const router = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', new MockAdapter()]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const loop = new AgentLoop({ router, driver, getConfig: () => cfg, onUiAction: uiSpy });

    const summary = await loop.run('open dashboard');
    expect(summary.status).toBe('completed');
    expect(summary.verdict).toBe('Done (Zyp UI)');
    expect(uiSpy).toHaveBeenCalledWith('open_dashboard');
    expect(shotSpy).not.toHaveBeenCalled();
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

  it('parses fenced JSON chat responses and blocks LLM from turning close commands into web_search', async () => {
    const fencedChat = new MockAdapter({
      chatHandler: async (req) => ({
        text: '```json\n{"action":"chat","reply":"Everything looks good here."}\n```',
        toolCalls: [],
        finishReason: 'stop',
        model: req.model,
        providerId: 'mock',
      }),
    });
    const cfg = getDefaultConfig();
    cfg.allowMockProvider = true;
    const chatRouter = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', fencedChat]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const chatMatch = await classifyIntentWithRouter('you look busy today', chatRouter);
    expect(chatMatch?.kind).toBe('chat');
    expect(chatMatch?.reply).toBe('Everything looks good here.');

    const badClose = new MockAdapter({
      chatHandler: async (req) => ({
        text: JSON.stringify({
          action: 'tool',
          useVision: false,
          intentName: 'web_search',
          tool: { name: 'web_search', args: { query: 'youtube', engine: 'google' } },
        }),
        toolCalls: [],
        finishReason: 'stop',
        model: req.model,
        providerId: 'mock',
      }),
    });
    const closeRouter = new ProviderRouter({
      adapters: new Map<ProviderId, ProviderAdapter>([['mock', badClose]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
    });
    const blocked = await classifyIntentWithRouter('please band kar do youtube tab', closeRouter);
    expect(blocked).toBeNull();
  });
});
