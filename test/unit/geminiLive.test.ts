import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import { downsampleFloat32ToInt16Pcm, isLiveInterruptPhrase } from '../../src/main/live/audioUtils';
import { GeminiLiveSession, resolveGeminiLiveVoiceName, type LiveWebSocketLike } from '../../src/main/live/session';
import { GEMINI_LIVE_MODEL } from '../../src/main/live/systemPrompt';
import { LIVE_TOOL_DECLARATIONS, LiveToolExecutor } from '../../src/main/live/tools';

class FakeWebSocket implements LiveWebSocketLike {
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: Array<Record<string, unknown>> = [];
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code: 1000, reason: 'normal' });
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(payload: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

describe('Gemini Live Core', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  function makeScratch(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-live-test-'));
    tempDirs.push(dir);
    return dir;
  }

  it('declares desktop and structured browser tools for Gemini Live', () => {
    const names = LIVE_TOOL_DECLARATIONS.map((d) => d.name);
    expect(names).toEqual([
      'open_app',
      'open_url',
      'search',
      'read_page',
      'click',
      'type_into',
      'press_key',
      'scroll',
      'go_back',
      'browser_tabs',
      'wait_for',
      'close_window',
      'type_or_paste',
      'volume',
      'screen_look',
      'write_and_run_code',
    ]);
  });

  it('sends valid gemini-4-live setup payload with transcription, tools, and sessionResumption', async () => {
    const sockets: FakeWebSocket[] = [];
    const driver = new MockDesktopDriver();
    const executor = new LiveToolExecutor({
      getDriver: () => driver,
      scratchDir: makeScratch(),
      requestConfirmation: async () => false,
    });
    const session = new GeminiLiveSession({
      getApiKey: () => 'test-key-not-real',
      toolExecutor: executor,
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        queueMicrotask(() => {
          ws.open();
          ws.receive({ setupComplete: {} });
        });
        return ws;
      },
    });

    const connected = await session.connect();
    expect(connected).toBe(true);
    expect(session.getState()).toBe('ready');
    const setup = sockets[0]!.sent[0]!['setup'] as Record<string, unknown>;
    expect(setup['model']).toBe(GEMINI_LIVE_MODEL);
    expect(setup['inputAudioTranscription']).toEqual({});
    expect(setup['outputAudioTranscription']).toEqual({});
    expect(setup['sessionResumption']).toEqual({});
    const tools = setup['tools'] as Array<{ functionDeclarations: unknown[] }>;
    expect(tools[0]!.functionDeclarations).toHaveLength(LIVE_TOOL_DECLARATIONS.length);
    session.close();
  });

  it('executes toolCall directly, replies with matching toolResponse id/name, and records latency', async () => {
    const sockets: FakeWebSocket[] = [];
    const driver = new MockDesktopDriver();
    const openSpy = vi.spyOn(driver, 'openUrl');
    const onTurnComplete = vi.fn();
    const executor = new LiveToolExecutor({
      getDriver: () => driver,
      scratchDir: makeScratch(),
      requestConfirmation: async () => false,
    });
    const session = new GeminiLiveSession({
      getApiKey: () => 'test-key',
      toolExecutor: executor,
      events: { onTurnComplete },
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        queueMicrotask(() => {
          ws.open();
          ws.receive({ setupComplete: {} });
        });
        return ws;
      },
    });

    await session.connect();
    session.sendAudioChunk('AAAA');
    expect(sockets[0]!.sent[1]).toEqual({
      realtimeInput: {
        audio: { mimeType: 'audio/pcm;rate=16000', data: 'AAAA' },
      },
    });
    session.sendAudioStreamEnd();
    sockets[0]!.receive({
      toolCall: {
        functionCalls: [{ id: 'tc_1', name: 'open_app', args: { name: 'youtube' } }],
      },
    });

    await vi.waitFor(() => {
      expect(
        sockets[0]!.sent.some((m) => Boolean(m['toolResponse'])),
      ).toBe(true);
    });

    expect(openSpy).toHaveBeenCalledWith('https://www.youtube.com');
    const tr = sockets[0]!.sent.find((m) => Boolean(m['toolResponse']))!['toolResponse'] as {
      functionResponses: Array<{ id: string; name: string; response: { result: { ok: boolean } } }>;
    };
    expect(tr.functionResponses[0]!.id).toBe('tc_1');
    expect(tr.functionResponses[0]!.name).toBe('open_app');
    expect(tr.functionResponses[0]!.response.result.ok).toBe(true);

    sockets[0]!.receive({
      serverContent: {
        modelTurn: {
          parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AAAA' } }],
        },
        outputTranscription: { text: 'YouTube khol diya.' },
        turnComplete: true,
      },
    });

    await vi.waitFor(() => expect(onTurnComplete).toHaveBeenCalledTimes(1));
    const metrics = onTurnComplete.mock.calls[0]![0];
    expect(metrics.toolsCalled).toEqual(['open_app']);
    expect(typeof metrics.endToFirstToolMs).toBe('number');
    session.close();
  });

  it('handles server interruption and "ruko" stop phrase immediately', async () => {
    const sockets: FakeWebSocket[] = [];
    const onInterrupted = vi.fn();
    const executor = new LiveToolExecutor({
      getDriver: () => new MockDesktopDriver(),
      scratchDir: makeScratch(),
      requestConfirmation: async () => false,
    });
    const session = new GeminiLiveSession({
      getApiKey: () => 'test-key',
      toolExecutor: executor,
      events: { onInterrupted },
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        queueMicrotask(() => {
          ws.open();
          ws.receive({ setupComplete: {} });
        });
        return ws;
      },
    });

    await session.connect();
    sockets[0]!.receive({ serverContent: { interrupted: true } });
    await vi.waitFor(() => expect(onInterrupted).toHaveBeenCalledWith('server-interrupted'));

    sockets[0]!.receive({ serverContent: { inputTranscription: { text: 'ruko' } } });
    await vi.waitFor(() => expect(onInterrupted).toHaveBeenCalledWith('stop-phrase'));
    expect(isLiveInterruptPhrase('ruko')).toBe(true);
    expect(isLiveInterruptPhrase('Stop!')).toBe(true);
    expect(isLiveInterruptPhrase('open notepad')).toBe(false);
    session.close();
  });

  it('persists sessionResumption handle and sends it on reconnect after goAway', async () => {
    const sockets: FakeWebSocket[] = [];
    const executor = new LiveToolExecutor({
      getDriver: () => new MockDesktopDriver(),
      scratchDir: makeScratch(),
      requestConfirmation: async () => false,
    });
    const session = new GeminiLiveSession({
      getApiKey: () => 'test-key',
      toolExecutor: executor,
      reconnectBaseMs: 25,
      createWebSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        queueMicrotask(() => {
          ws.open();
          ws.receive({ setupComplete: {} });
        });
        return ws;
      },
    });

    await session.connect();
    sockets[0]!.receive({ sessionResumptionUpdate: { newHandle: 'handle_xyz_123' } });
    await vi.waitFor(() => expect(session.getResumeHandle()).toBe('handle_xyz_123'));

    sockets[0]!.receive({ goAway: { timeLeft: '1s' } });
    await vi.waitFor(() => expect(sockets.length).toBeGreaterThanOrEqual(2), { timeout: 2000 });
    const setup2 = sockets[1]!.sent[0]!['setup'] as Record<string, unknown>;
    expect(setup2['sessionResumption']).toEqual({ handle: 'handle_xyz_123' });
    session.close();
  });

  it('triggers quiet fallback cleanly when Gemini API key is missing', async () => {
    const onFallbackNeeded = vi.fn();
    const executor = new LiveToolExecutor({
      getDriver: () => new MockDesktopDriver(),
      scratchDir: makeScratch(),
      requestConfirmation: async () => false,
    });
    const session = new GeminiLiveSession({
      getApiKey: () => undefined,
      toolExecutor: executor,
      events: { onFallbackNeeded },
    });

    const ok = await session.connect();
    expect(ok).toBe(false);
    expect(session.getState()).toBe('fallback');
    expect(onFallbackNeeded).toHaveBeenCalledTimes(1);
  });

  it('opens Python write_and_run_code in IDLE editor (-e) and verifies read-back', async () => {
    const scratch = makeScratch();
    const spawnDetached = vi.fn(() => true);
    const runExecFile = vi.fn(async () => ({ stdout: '', stderr: '' }));
    const executor = new LiveToolExecutor({
      getDriver: () => new MockDesktopDriver(),
      scratchDir: scratch,
      platform: 'win32',
      requestConfirmation: async () => false,
      spawnDetached,
      resolvePythonPaths: async () => ({ python: 'C:\\py\\python.exe', pythonw: 'C:\\py\\pythonw.exe' }),
      runExecFile,
    });

    const code = 'score = 0\nprint("Hangman", score)\n';
    const res = await executor.execute('write_and_run_code', {
      language: 'python',
      filename: '../hangman.py',
      code,
    });

    expect(res.ok).toBe(true);
    const savedPath = path.join(scratch, 'hangman.py');
    expect(fs.existsSync(savedPath)).toBe(true);
    expect(fs.readFileSync(savedPath, 'utf8')).toBe(code);
    expect(runExecFile).toHaveBeenCalledWith('C:\\py\\python.exe', ['-m', 'py_compile', savedPath], {
      timeout: 6000,
    });
    expect(spawnDetached).toHaveBeenCalledWith('C:\\py\\pythonw.exe', ['-m', 'idlelib', '-e', savedPath]);
    expect(res.data?.['mode']).toBe('idle-editor');

    // Even if model passes useShell=true, refuse bare shell unless user explicitly asked for shell
    executor.setLastUserText('python mein hangman banao');
    const overrideRes = await executor.execute('write_and_run_code', {
      language: 'python',
      filename: 'hangman.py',
      code,
      useShell: true,
    });
    expect(overrideRes.ok).toBe(true);
    expect(overrideRes.data?.['mode']).toBe('idle-editor');

    // When user explicitly asks for the shell/terminal, allow shell mode
    executor.setLastUserText('run hangman.py in the terminal shell');
    const shellRes = await executor.execute('write_and_run_code', {
      language: 'python',
      filename: 'hangman.py',
      code,
      useShell: true,
    });
    expect(shellRes.ok).toBe(true);
    expect(shellRes.data?.['mode']).toBe('shell');
  });

  it('blocks destructive delete/send/pay/submit actions unless confirmation approves', async () => {
    const requestConfirmation = vi.fn(async () => false);
    const driver = new MockDesktopDriver();
    const typeSpy = vi.spyOn(driver, 'type');
    const executor = new LiveToolExecutor({
      getDriver: () => driver,
      scratchDir: makeScratch(),
      requestConfirmation,
    });

    const delRes = await executor.execute('type_or_paste', { text: 'rm -rf important_folder' });
    expect(delRes.ok).toBe(false);
    expect(delRes.blocked).toBe(true);
    expect(delRes.needsConfirmation).toBe(true);
    expect(requestConfirmation).toHaveBeenCalledWith(expect.any(String), 'delete');
    expect(typeSpy).not.toHaveBeenCalled();

    const payRes = await executor.execute('open_url', { url: 'https://example.com/checkout' });
    expect(payRes.blocked).toBe(true);
    expect(payRes.needsConfirmation).toBe(true);
  });

  it('downsamples Float32 PCM to 16 kHz Int16 LE accurately', () => {
    const input = new Float32Array(4800).fill(0.5);
    const out = downsampleFloat32ToInt16Pcm(input, 48000, 16000);
    expect(out.length).toBe(1600);
    expect(out[0]).toBeGreaterThan(16000);
    expect(out[0]).toBeLessThan(17000);
  });

  it('sanitizes OS voice names to a valid Gemini Live prebuilt voice', () => {
    expect(resolveGeminiLiveVoiceName('Microsoft Heera - English (India)')).toBe('Puck');
    expect(resolveGeminiLiveVoiceName(undefined)).toBe('Puck');
    expect(resolveGeminiLiveVoiceName('Kore')).toBe('Kore');
  });
});
