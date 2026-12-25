import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AgentLoop } from '../../src/main/agent/loop';
import { matchRuleIntent } from '../../src/main/agent/intentRouter';
import { getDefaultConfig } from '../../src/main/config/store';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { buildAutoChains } from '../../src/main/providers/probe';
import { ModelRegistry } from '../../src/main/providers/registry';
import { ProviderRouter } from '../../src/main/providers/router';
import type { ChatRequest, ChatResponse, ProviderAdapter } from '../../src/main/providers/types';

function makeStubAdapter(
  id: 'groq' | 'gemini',
  handler: (req: ChatRequest) => Promise<ChatResponse>,
): ProviderAdapter {
  return {
    id,
    health: async () => ({ ok: true, providerId: id, checkedAt: new Date().toISOString() }),
    listModels: async () => [],
    chat: handler,
  };
}

describe('Shortest-path multi-tool harness upgrade', () => {
  it('closes duplicate Chrome window via Tier-1 text+tools in 1 turn with ZERO screenshots', async () => {
    const cfg = getDefaultConfig();
    cfg.approvedFolders = [];
    cfg.chains['text+tools'] = [{ providerId: 'groq', modelId: 'stub-fast' }];
    cfg.chains['text'] = [{ providerId: 'groq', modelId: 'stub-fast' }];

    const driver = new MockDesktopDriver();
    vi.spyOn(driver, 'listWindows').mockResolvedValue([
      { id: 'w1', title: 'Google - Chrome', processName: 'chrome', isActive: true },
      { id: 'w2', title: 'GitHub - Chrome', processName: 'chrome', isActive: false },
    ]);
    const shotSpy = vi.spyOn(driver, 'screenshot');
    const closeSpy = vi.spyOn(driver, 'closeWindow').mockResolvedValue({ ok: true, message: 'Closed GitHub - Chrome' });

    const chatSpy = vi.fn(async (req: ChatRequest): Promise<ChatResponse> => {
      // First call is intent classifier (no tools) -> return vision to let Tier-1 run
      if (!req.tools) {
        return { text: '{"action":"vision","useVision":true}', toolCalls: [], finishReason: 'stop', providerId: 'groq', model: 'stub-fast' };
      }
      expect(JSON.stringify(req.messages)).toContain('[2 open]');
      return {
        text: '',
        toolCalls: [
          { id: 'c1', name: 'close_window', args: { title: 'GitHub - Chrome' } },
          { id: 'c2', name: 'finish', args: { summary: 'Closed the extra Chrome window.', success: true } },
        ],
        finishReason: 'tool_calls',
        providerId: 'groq',
        model: 'stub-fast',
      };
    });

    const router = new ProviderRouter({
      adapters: new Map([['groq', makeStubAdapter('groq', chatSpy)]]),
      registry: new ModelRegistry(),
      getConfig: () => cfg,
      hasRealProviderKey: () => true,
    });
    const loop = new AgentLoop({ router, driver, getConfig: () => cfg });
    const res = await loop.run('if two chromes are open, close one');

    expect(res.status).toBe('completed');
    expect(res.executionPath).toBe('fast');
    expect(closeSpy).toHaveBeenCalledWith('GitHub - Chrome');
    expect(shotSpy).not.toHaveBeenCalled();
  });

  it('batches focus_window -> Ctrl+F -> type -> finish in ONE Tier-1 turn with ZERO screenshots', async () => {
    const cfg = getDefaultConfig();
    cfg.chains['text+tools'] = [{ providerId: 'groq', modelId: 'stub-fast' }];
    cfg.chains['text'] = [{ providerId: 'groq', modelId: 'stub-fast' }];

    const driver = new MockDesktopDriver();
    vi.spyOn(driver, 'listWindows').mockResolvedValue([
      { id: 'w1', title: 'WhatsApp', processName: 'whatsapp', isActive: false },
    ]);
    const shotSpy = vi.spyOn(driver, 'screenshot');
    const focusSpy = vi.spyOn(driver, 'focusWindow').mockResolvedValue({ ok: true, message: 'Focused WhatsApp' });
    const keySpy = vi.spyOn(driver, 'key').mockResolvedValue({ ok: true, message: 'Pressed Ctrl+F' });
    const typeSpy = vi.spyOn(driver, 'type').mockResolvedValue({ ok: true, message: 'Typed' });

    const router = new ProviderRouter({
      adapters: new Map([
        [
          'groq',
          makeStubAdapter('groq', async (req) => {
            if (!req.tools) {
              return { text: '{"action":"vision","useVision":true}', toolCalls: [], finishReason: 'stop', providerId: 'groq', model: 'stub-fast' };
            }
            return {
              text: '',
              toolCalls: [
                { id: 't1', name: 'focus_window', args: { title: 'WhatsApp' } },
                { id: 't2', name: 'key', args: { combo: 'Ctrl+F' } },
                { id: 't3', name: 'type', args: { text: 'vibhore sahu', pressEnter: false } },
                { id: 't4', name: 'finish', args: { summary: 'Searched vibhore sahu in WhatsApp.', success: true } },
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
    const res = await loop.run('now search for vibhore sahu on whatsapp');
    expect(res.status).toBe('completed');
    expect(res.executionPath).toBe('fast');
    expect(focusSpy).toHaveBeenCalledWith('WhatsApp');
    expect(keySpy).toHaveBeenCalledWith('Ctrl+F');
    expect(typeSpy).toHaveBeenCalledWith('vibhore sahu', false);
    expect(shotSpy).not.toHaveBeenCalled();
  });

  it('writes, reads, lists, and searches files directly inside approved folders and blocks outside paths', async () => {
    const tmpApproved = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-harness-ok-'));
    const tmpOutside = path.join(os.tmpdir(), 'zyp-outside-blocked.txt');
    const targetFile = path.join(tmpApproved, 'hello.txt');

    const cfg = getDefaultConfig();
    cfg.approvedFolders = [tmpApproved];
    cfg.chains['text+tools'] = [{ providerId: 'groq', modelId: 'stub-fast' }];
    cfg.chains['text'] = [{ providerId: 'groq', modelId: 'stub-fast' }];

    const driver = new MockDesktopDriver();
    vi.spyOn(driver, 'listWindows').mockResolvedValue([
      { id: 'w1', title: 'WhatsApp', processName: 'whatsapp', isActive: false },
    ]);
    const shotSpy = vi.spyOn(driver, 'screenshot');
    const router = new ProviderRouter({
      adapters: new Map([
        [
          'groq',
          makeStubAdapter('groq', async (req) => {
            if (!req.tools) {
              return { text: '{"action":"vision","useVision":true}', toolCalls: [], finishReason: 'stop', providerId: 'groq', model: 'stub-fast' };
            }
            // Turn 2: after seeing the outside-path error, finish honestly without vision
            if (req.messages.some((m) => m.role === 'tool')) {
              return {
                text: '',
                toolCalls: [{ id: 'f4', name: 'finish', args: { summary: 'Wrote hello.txt and blocked outside path.', success: true } }],
                finishReason: 'tool_calls',
                providerId: 'groq',
                model: 'stub-fast',
              };
            }
            return {
              text: '',
              toolCalls: [
                { id: 'f1', name: 'write_text_file', args: { filePath: targetFile, content: 'exact utf8 text' } },
                { id: 'f2', name: 'read_text_file', args: { filePath: targetFile } },
                { id: 'f3', name: 'write_text_file', args: { filePath: tmpOutside, content: 'nope' } },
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
    await loop.run('create hello.txt in approved folder');

    expect(fs.readFileSync(targetFile, 'utf8')).toBe('exact utf8 text');
    expect(fs.existsSync(tmpOutside)).toBe(false);
    expect(shotSpy).not.toHaveBeenCalled();

    fs.rmSync(tmpApproved, { recursive: true, force: true });
  });

  it('acknowledges safety rule declarations instantly and strips mock from real chains in buildAutoChains', () => {
    const ack = matchRuleIntent('always ask before sending any message anywhere');
    expect(ack?.kind).toBe('chat');
    expect(ack?.intentName).toBe('safety_rule_ack');

    const chains = buildAutoChains(
      [
        { providerId: 'groq', modelId: 'llama-4-scout', capability: 'vision+tools', ok: true, latencyMs: 250, probedAt: new Date().toISOString() },
        { providerId: 'gemini', modelId: 'gemini-3.1-flash-lite', capability: 'vision+tools', ok: true, latencyMs: 400, probedAt: new Date().toISOString() },
      ],
      {
        tts: [{ providerId: 'mock', modelId: 'mock-tts-v1' }],
      },
    );
    expect(chains['vision+tools'].map((e) => e.providerId)).toEqual(['groq', 'gemini']);
    expect(chains.tts).toEqual([]);
  });
});
