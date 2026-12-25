import { describe, expect, it, vi } from 'vitest';
import { AgentLoop } from '../../src/main/agent/loop';
import { evaluateToolPrecondition } from '../../src/main/agent/reasoning';
import { ZypBrowserLayer } from '../../src/main/browser/playwrightLayer';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ChatRequest, ChatResponse, ProviderAdapter } from '../../src/main/providers/types';

function makeStub(handler: (req: ChatRequest) => Promise<ChatResponse>): ProviderAdapter {
  return {
    id: 'groq',
    health: async () => ({ ok: true, providerId: 'groq', checkedAt: new Date().toISOString() }),
    listModels: async () => [],
    chat: handler,
  };
}

describe('Conditional logical reasoning & CDP/DOM browser harness', () => {
  it('refuses to close the sole Chrome window when user says "if two chromes are open, close one"', () => {
    const res = evaluateToolPrecondition(
      { name: 'close_window', args: { title: 'Chrome' } },
      {
        userCommand: 'if two chromes are open, close one',
        openWindows: [
          { id: 'w1', title: 'Google - Chrome', processName: 'chrome', isActive: true },
          { id: 'w2', title: 'Notepad', processName: 'notepad', isActive: false },
        ],
        browserConnected: false,
      },
    );
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('only 1');
  });

  it('allows closing duplicate Chrome when 2 Chrome windows are genuinely open', () => {
    const res = evaluateToolPrecondition(
      { name: 'close_window', args: { title: 'GitHub - Chrome' } },
      {
        userCommand: 'if two chromes are open, close one',
        openWindows: [
          { id: 'w1', title: 'Google - Chrome', processName: 'chrome', isActive: true },
          { id: 'w2', title: 'GitHub - Chrome', processName: 'chrome', isActive: false },
        ],
        browserConnected: false,
      },
    );
    expect(res.ok).toBe(true);
  });

  it('never executes Ctrl+F or typing when preceding focus_window failed', async () => {
    const cfg = getDefaultConfig();
    cfg.chains['text+tools'] = [{ providerId: 'groq', modelId: 'stub-fast' }];
    cfg.chains['text'] = [{ providerId: 'groq', modelId: 'stub-fast' }];

    const driver = new MockDesktopDriver();
    vi.spyOn(driver, 'listWindows').mockResolvedValue([
      { id: 'w1', title: 'Untitled - Notepad', processName: 'notepad', isActive: true },
    ]);
    const keySpy = vi.spyOn(driver, 'key');
    const typeSpy = vi.spyOn(driver, 'type');

    const router = new ProviderRouter({
      adapters: new Map([
        [
          'groq',
          makeStub(async (req) => {
            if (!req.tools) {
              return { text: '{"action":"vision","useVision":true}', toolCalls: [], finishReason: 'stop', providerId: 'groq', model: 'stub-fast' };
            }
            if (req.messages.some((m) => m.role === 'tool')) {
              return {
                text: '',
                toolCalls: [{ id: 'f1', name: 'finish', args: { summary: 'WhatsApp is not open.', success: false } }],
                finishReason: 'tool_calls',
                providerId: 'groq',
                model: 'stub-fast',
              };
            }
            return {
              text: '',
              toolCalls: [
                {
                  id: 'th1',
                  name: 'think',
                  args: {
                    goal: 'Search vibhore in WhatsApp',
                    observedFacts: 'Only Notepad is open',
                    conditionCheck: 'Is WhatsApp open?',
                    chosenPath: 'focus_window(WhatsApp) then search',
                    fallbackIfFalse: 'Tell user WhatsApp is not open',
                  },
                },
                { id: 'a1', name: 'focus_window', args: { title: 'WhatsApp' } },
                { id: 'a2', name: 'key', args: { combo: 'Ctrl+F' } },
                { id: 'a3', name: 'type', args: { text: 'vibhore', pressEnter: false } },
              ],
              finishReason: 'tool_calls',
              providerId: 'groq',
              model: 'stub-fast',
            };
          }),
        ],
      ]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
    });

    const loop = new AgentLoop({ router, driver, getConfig: () => cfg });
    const res = await loop.run('search vibhore in whatsapp');
    expect(res.status).toBe('failed');
    expect(keySpy).not.toHaveBeenCalled();
    expect(typeSpy).not.toHaveBeenCalled();
  });

  it('rejects non-loopback CDP endpoints and gates DOM tools until browser is attached', async () => {
    const layer = new ZypBrowserLayer('/tmp/zyp-test');
    const bad = await layer.connectCdp('https://evil.example:9222');
    expect(bad.ok).toBe(false);
    expect(bad.message).toContain('localhost');

    const pre = evaluateToolPrecondition(
      { name: 'browser_click_dom', args: { text: 'Sign in' } },
      { userCommand: 'click sign in', openWindows: [], browserConnected: false },
    );
    expect(pre.ok).toBe(false);
    expect(pre.reason).toContain('browser_attach_or_open');
  });

  it('executes DOM read+click via attached browser layer with zero screenshots', async () => {
    const cfg = getDefaultConfig();
    cfg.chains['text+tools'] = [{ providerId: 'groq', modelId: 'stub-fast' }];
    cfg.chains['text'] = [{ providerId: 'groq', modelId: 'stub-fast' }];

    const fakeBrowser = {
      isConnected: () => true,
      readPage: vi.fn().mockResolvedValue({ url: 'https://accounts.google.com', title: 'Choose account', language: 'en', text: 'Fakhri Grains Barwani', headings: [], links: [], formFields: [] }),
      getInteractiveElements: vi.fn().mockResolvedValue([{ index: 0, tag: 'button', role: 'button', label: 'Fakhri Grains Barwani', isPassword: false, isSensitive: false, disabled: false }]),
      hasCaptchaOrOtpGate: vi.fn().mockResolvedValue(null),
      clickElement: vi.fn().mockResolvedValue({ ok: true, message: 'Clicked [0:button] "Fakhri Grains Barwani".' }),
    } as unknown as ZypBrowserLayer;

    const driver = new MockDesktopDriver();
    const shotSpy = vi.spyOn(driver, 'screenshot');
    const router = new ProviderRouter({
      adapters: new Map([
        [
          'groq',
          makeStub(async (req) => {
            if (!req.tools) {
              return { text: '{"action":"vision","useVision":true}', toolCalls: [], finishReason: 'stop', providerId: 'groq', model: 'stub-fast' };
            }
            if (!req.messages.some((m) => m.role === 'tool')) {
              return {
                text: '',
                toolCalls: [{ id: 'd1', name: 'browser_read_dom', args: { maxElements: 20 } }],
                finishReason: 'tool_calls',
                providerId: 'groq',
                model: 'stub-fast',
              };
            }
            return {
              text: '',
              toolCalls: [
                { id: 'd2', name: 'browser_click_dom', args: { text: 'Fakhri Grains Barwani' } },
                { id: 'd3', name: 'finish', args: { summary: 'Selected Fakhri Grains Barwani.', success: true } },
              ],
              finishReason: 'tool_calls',
              providerId: 'groq',
              model: 'stub-fast',
            };
          }),
        ],
      ]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
    });

    const loop = new AgentLoop({ router, driver, browser: fakeBrowser, getConfig: () => cfg });
    const res = await loop.run('choose the fakhri grains barwani google account');
    expect(res.status).toBe('completed');
    expect(res.executionPath).toBe('fast');
    expect(fakeBrowser.clickElement).toHaveBeenCalledWith({ text: 'Fakhri Grains Barwani' });
    expect(shotSpy).not.toHaveBeenCalled();
  });
});
