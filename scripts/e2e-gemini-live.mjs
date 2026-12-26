import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { _electron as electron } from 'playwright-core';

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, '.agent', 'e2e', `live-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const WAV_DIR = path.join(OUT_DIR, 'wavs');

fs.mkdirSync(WAV_DIR, { recursive: true });

function readWavPcm(wavPath) {
  const buf = fs.readFileSync(wavPath);
  let dataStart = 44;
  let dataSize = buf.length - 44;
  for (let i = 12; i < Math.min(128, buf.length - 8); i++) {
    if (buf.toString('ascii', i, i + 4) === 'data') {
      dataSize = buf.readUInt32LE(i + 4);
      dataStart = i + 8;
      break;
    }
  }
  const pcm = buf.subarray(dataStart, dataStart + dataSize);
  // Find actual end of speech (last sample above modest threshold) for accurate latency timing
  let lastNonSilentSample = 0;
  const totalSamples = Math.floor(pcm.length / 2);
  for (let i = 0; i < totalSamples; i++) {
    if (Math.abs(pcm.readInt16LE(i * 2)) > 250) lastNonSilentSample = i;
  }
  return {
    pcm,
    speechEndOffsetMs: Math.round((lastNonSilentSample / 16000) * 1000),
    totalMs: Math.round((totalSamples / 16000) * 1000),
  };
}

async function runPowerShell(cmd) {
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
    timeout: 10000,
  });
  return String(stdout || '').trim();
}

async function cleanupWindowsAndScratch(createdFiles) {
  try {
    await runPowerShell(`
      Get-Process -Name notepad -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }
      Get-Process -Name pythonw -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*hangman*' -or $_.MainWindowTitle -like '*.py*' } | ForEach-Object { $_.CloseMainWindow() | Out-Null }
    `);
  } catch {
    // ignore cleanup warnings
  }
  for (const fp of createdFiles) {
    try {
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch {
      // ignore
    }
  }
}

async function waitForEvent(dashboard, predicate, timeoutMs = 15000, fromSeq = 0) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const events = await dashboard.evaluate(() => window.zyp.debugGetEvents());
    const hit = events.find((e) => e.seq > fromSeq && predicate(e));
    if (hit) return { hit, events };
    await new Promise((r) => setTimeout(r, 120));
  }
  const events = await dashboard.evaluate(() => window.zyp.debugGetEvents());
  return { hit: null, events };
}

async function streamWavThroughAudioHost(audioHost, wavPath) {
  const { pcm, speechEndOffsetMs } = readWavPcm(wavPath);
  // Stream real 16 kHz Int16 LE PCM chunks (~100ms / 3200 bytes) in real time
  const chunkBytes = 3200;
  const maxBytes = Math.min(pcm.length, Math.ceil(((speechEndOffsetMs + 250) / 1000) * 32000));
  let offset = 0;
  const speechStartWall = Date.now();
  while (offset < maxBytes) {
    const end = Math.min(maxBytes, offset + chunkBytes);
    const b64 = pcm.subarray(offset, end).toString('base64');
    await audioHost.evaluate((data) => window.zyp.sendLiveAudioChunk(data), b64);
    offset = end;
    await new Promise((r) => setTimeout(r, 95));
  }
  const speechEndedAt = Date.now();
  await audioHost.evaluate(() => window.zyp.sendLiveSpeechEnd());
  return { speechStartWall, speechEndedAt, speechEndOffsetMs };
}

async function main() {
  console.log('[E2E] Generating 16 kHz mono WAV fixtures...');
  await execFileAsync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(ROOT, 'scripts', 'generate-live-wavs.ps1'),
    '-OutDir',
    WAV_DIR,
  ]);

  const notepadWav = path.join(WAV_DIR, '01_open_notepad.wav');
  const notepadMeta = readWavPcm(notepadWav);
  const env = { ...process.env, ZYP_DEBUG_RIG: '1' };
  delete env['ELECTRON_RUN_AS_NODE'];

  // Ensure config uses Real desktop for the live test (in isolated test dir OR real userData)
  const app = await electron.launch({
    args: [
      path.join(ROOT, 'dist-electron', 'main', 'index.js'),
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${notepadWav}`,
    ],
    env,
    timeout: 25000,
  });

  const results = [];
  const createdFiles = [];
  const consoleErrors = [];

  try {
    const windows = await Promise.race([
      (async () => {
        for (let i = 0; i < 40; i++) {
          const ws = app.windows();
          const hasDash = ws.some((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host'));
          const hasAudio = ws.some((w) => w.url().includes('#audio-host'));
          const hasFloat = ws.some((w) => w.url().includes('#floating'));
          if (hasDash && hasAudio && hasFloat) return ws;
          await new Promise((r) => setTimeout(r, 250));
        }
        return app.windows();
      })(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out waiting for windows')), 12000)),
    ]);

    const dashboard = windows.find((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host'));
    const audioHost = windows.find((w) => w.url().includes('#audio-host'));
    if (!dashboard || !audioHost) throw new Error('Missing dashboard or audioHost window');

    for (const w of windows) {
      w.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
    }

    // Ensure Real Desktop mode for this test
    await dashboard.evaluate(async () => {
      const cfg = await window.zyp.getConfig();
      if (cfg.useMockDesktop) {
        await window.zyp.updateConfig({ useMockDesktop: false, realDesktopConfirmed: true });
      }
    });

    // Wait for persistent Gemini Live session to become ready
    const readyRes = await waitForEvent(
      dashboard,
      (e) => e.name === 'live:state' && e.detail?.state === 'ready',
      15000,
      0,
    );
    if (!readyRes.hit) {
      throw new Error(`Gemini Live did not reach ready state. Events: ${JSON.stringify(readyRes.events.slice(-10))}`);
    }
    console.log('[E2E] Gemini Live ready (models/gemini-4-live)');

    const getLastSeq = async () => {
      const evs = await dashboard.evaluate(() => window.zyp.debugGetEvents());
      return evs.length ? evs[evs.length - 1].seq : 0;
    };

    // TEST 1: REAL MIC PATH -> ScriptProcessorNode -> IPC -> Gemini Live -> "open notepad"
    {
      const baseline = await getLastSeq();
      await dashboard.evaluate(() => window.zyp.startVoiceCapture('tap'));
      const streamStarted = await waitForEvent(
        dashboard,
        (e) => e.name === 'audioHost:liveStreamStarted',
        6000,
        baseline,
      );
      const streamStartedAt = streamStarted.hit ? Date.parse(streamStarted.hit.timestamp) : Date.now();
      const waitTool = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:toolStart' && e.detail?.name === 'open_app',
        18000,
        baseline,
      );
      await dashboard.evaluate(() => window.zyp.stopVoiceCapture());
      const toolResultWait = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:toolResult' && e.detail?.toolName === 'open_app',
        6000,
        baseline,
      );
      const speechEndWall = streamStartedAt + notepadMeta.speechEndOffsetMs;
      const toolAt = waitTool.hit ? Date.parse(waitTool.hit.timestamp) : null;
      const endToActionMs = toolAt ? Math.max(0, toolAt - speechEndWall) : null;
      const notepadCount = Number(
        await runPowerShell('(Get-Process -Name notepad -ErrorAction SilentlyContinue | Measure-Object).Count; exit 0'),
      );
      const t1Events = waitTool.events.filter((e) => e.seq > baseline).map((e) => ({
        name: e.name,
        t: Date.parse(e.timestamp) - streamStartedAt,
        detail: e.detail,
      }));
      console.log('[E2E] T1 TIMELINE (ms from streamStarted):', JSON.stringify(t1Events));
      const t1TurnDone = await waitForEvent(dashboard, (e) => e.name === 'live:turnComplete', 4000, baseline);
      const t1EndToTool = t1TurnDone.hit?.detail?.endToFirstToolMs;
      const ok = Boolean(waitTool.hit && toolResultWait.hit?.detail?.ok && notepadCount > 0);
      results.push({
        test: '1. open notepad (real mic capture)',
        ok,
        endToActionMs: typeof t1EndToTool === 'number' ? t1EndToTool : endToActionMs,
        detail: `notepadProcs=${notepadCount} tool=${toolResultWait.hit?.detail?.message ?? 'missing'} wallFromWavEndMs=${endToActionMs}`,
      });
      console.log('[E2E] T1:', results[results.length - 1]);
      await dashboard.evaluate(() => window.zyp.stopLiveSession());
      await new Promise((r) => setTimeout(r, 800));
    }

    // TEST 2: "open youtube" (same persistent session, streamed 16kHz PCM audio)
    {
      const baseline = await getLastSeq();
      const { speechEndedAt } = await streamWavThroughAudioHost(
        audioHost,
        path.join(WAV_DIR, '02_open_youtube.wav'),
      );
      const waitTool = await waitForEvent(
        dashboard,
        (e) =>
          e.name === 'live:toolStart' &&
          (e.detail?.name === 'open_app' || e.detail?.name === 'open_url'),
        12000,
        baseline,
      );
      const toolDone = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:toolResult',
        6000,
        baseline,
      );
      const turnDone = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:turnComplete' && e.detail?.turnId >= 2,
        12000,
        baseline,
      );
      const serverLatency = turnDone.hit?.detail?.endToFirstToolMs;
      const wallLatency = waitTool.hit ? Math.max(0, Date.parse(waitTool.hit.timestamp) - speechEndedAt) : null;
      const ok = Boolean(waitTool.hit && toolDone.hit?.detail?.ok);
      results.push({
        test: '2. open youtube (persistent session)',
        ok,
        endToActionMs: typeof wallLatency === 'number' ? wallLatency : serverLatency,
        detail: `tool=${toolDone.hit?.detail?.toolName}:${toolDone.hit?.detail?.message ?? 'missing'} serverMs=${serverLatency ?? 'n/a'} wallMs=${wallLatency}`,
      });
      console.log('[E2E] T2:', results[results.length - 1]);
      await new Promise((r) => setTimeout(r, 800));
    }

    // TEST 3: "python mein hangman banao" -> verify saved file + IDLE editor window (NOT bare shell!)
    let hangmanFile = null;
    {
      const baseline = await getLastSeq();
      const { speechEndedAt } = await streamWavThroughAudioHost(
        audioHost,
        path.join(WAV_DIR, '03_hangman.wav'),
      );
      const toolDone = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:toolResult' && e.detail?.toolName === 'write_and_run_code',
        30000,
        baseline,
      );
      const wallLatency = toolDone.hit ? Math.max(0, Date.parse(toolDone.hit.timestamp) - speechEndedAt) : null;
      hangmanFile = toolDone.hit?.detail?.filePath ?? null;
      if (hangmanFile) createdFiles.push(hangmanFile);
      let idleTitles = '';
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 500));
        idleTitles = await runPowerShell(
          "$p = Get-Process -Name pythonw -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne '' }; if ($p) { ($p | Select-Object -ExpandProperty MainWindowTitle) -join ' | ' }; exit 0",
        ).catch(() => '');
        if (idleTitles.toLowerCase().includes('.py') || idleTitles.toLowerCase().includes('hangman')) {
          break;
        }
      }
      const fileExists = hangmanFile ? fs.existsSync(hangmanFile) : false;
      const isIdleEditor =
        toolDone.hit?.detail?.mode === 'idle-editor' &&
        (idleTitles.toLowerCase().includes('.py') || idleTitles.toLowerCase().includes('hangman')) &&
        !/^idle shell/i.test(idleTitles.trim());
      const ok = Boolean(toolDone.hit?.detail?.ok && fileExists && isIdleEditor);
      results.push({
        test: '3. python mein hangman banao (IDLE editor)',
        ok,
        endToActionMs: wallLatency,
        detail: `file=${hangmanFile} exists=${fileExists} mode=${toolDone.hit?.detail?.mode} idleTitle="${idleTitles.replace(/\r?\n/g, ' | ')}"`,
      });
      console.log('[E2E] T3:', results[results.length - 1]);
      await new Promise((r) => setTimeout(r, 1200));
    }

    // TEST 4: Follow-up "isme score add karo" -> remembers hangman file & adds score!
    {
      const baseline = await getLastSeq();
      const { speechEndedAt } = await streamWavThroughAudioHost(
        audioHost,
        path.join(WAV_DIR, '04_add_score.wav'),
      );
      const toolDone = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:toolResult' && e.detail?.toolName === 'write_and_run_code',
        30000,
        baseline,
      );
      const wallLatency = toolDone.hit ? Math.max(0, Date.parse(toolDone.hit.timestamp) - speechEndedAt) : null;
      const updatedPath = toolDone.hit?.detail?.filePath ?? hangmanFile;
      if (updatedPath && !createdFiles.includes(updatedPath)) createdFiles.push(updatedPath);
      const codeAfter = updatedPath && fs.existsSync(updatedPath) ? fs.readFileSync(updatedPath, 'utf8') : '';
      const hasScore = /score/i.test(codeAfter);
      const ok = Boolean(toolDone.hit?.detail?.ok && hasScore);
      results.push({
        test: '4. follow-up "isme score add karo"',
        ok,
        endToActionMs: wallLatency,
        detail: `updated=${updatedPath} hasScore=${hasScore} bytes=${codeAfter.length}`,
      });
      console.log('[E2E] T4:', results[results.length - 1]);
      await new Promise((r) => setTimeout(r, 1200));
    }

    // TEST 5: Interruption mid-reply + follow-up turn works
    {
      const baseline = await getLastSeq();
      await streamWavThroughAudioHost(audioHost, path.join(WAV_DIR, '05_long_explain.wav'));
      // Wait for assistant reply audio/text to begin before interrupting
      await waitForEvent(dashboard, (e) => e.name === 'live:outputFinal', 5000, baseline).catch(() => null);
      const interruptAt = Date.now();
      await dashboard.evaluate(() => window.zyp.stopLiveSession());
      const intWait = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:interrupted' || e.name === 'audioHost:liveInterrupted',
        3000,
        baseline,
      );
      const stopLatencyMs = intWait.hit ? Math.max(0, Date.parse(intWait.hit.timestamp) - interruptAt) : null;

      // Verify persistent session responds to a new turn right after interruption
      const followBase = await getLastSeq();
      await streamWavThroughAudioHost(audioHost, path.join(WAV_DIR, '06_ready.wav'));
      const followTurn = await waitForEvent(
        dashboard,
        (e) => e.name === 'live:outputFinal' || e.name === 'live:turnComplete',
        12000,
        followBase,
      );
      const ok = Boolean(intWait.hit && stopLatencyMs !== null && stopLatencyMs < 500 && followTurn.hit);
      results.push({
        test: '5. interruption + recovery',
        ok,
        endToActionMs: stopLatencyMs,
        detail: `interrupted=${Boolean(intWait.hit)} stopMs=${stopLatencyMs} recovered=${Boolean(followTurn.hit)}`,
      });
      console.log('[E2E] T5:', results[results.length - 1]);
    }

    const report = {
      timestamp: new Date().toISOString(),
      model: 'models/gemini-4-live',
      results,
      consoleErrors,
      passed: results.every((r) => r.ok),
    };
    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
    console.log('\n[E2E] SUMMARY:', JSON.stringify(report, null, 2));
    process.exitCode = report.passed ? 0 : 1;
  } finally {
    await cleanupWindowsAndScratch(createdFiles);
    await Promise.race([
      app.close().catch(() => undefined),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  }
}

main()
  .catch((err) => {
    console.error('[E2E] FAILED:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    process.exit(process.exitCode ?? 0);
  });
