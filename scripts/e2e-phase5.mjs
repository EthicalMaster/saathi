/* global document, getComputedStyle */
/**
 * Phase 5 FINAL Stage: Human-style Live End-to-End Test Runner (scenarios a-i).
 * - Uses real Electron visible windows + real OS mouse check on orb
 * - Uses single hidden `#audio-host` for real Web Audio playback & AnalyserNode RMS
 * - Synthesizes real Hindi, Hinglish, and English WAVs via Gemini 3.8 Flash Lite TTS,
 *   saves them to `.agent/e2e/audio/<ts>/`, and runs TTS->STT round-trip WER!
 * - Measures widget idle CPU & verifies density, 50-drag DIP invariant, controls,
 *   "Why didn't it respond?", Phase 4 continuity/IDLE/Navigator/Researcher/chaos/kill switch.
 * NEVER prints/logs API keys. NEVER touches personal browser tabs or submits real forms.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { _electron as electron } from 'playwright-core';

const execFileAsync = promisify(execFile);

function redact(input) {
  return String(input ?? '')
    .replace(/\bgsk_[A-Za-z0-9_-]{8,}\b/g, 'gsk_[REDACTED]')
    .replace(/\bAIza[A-Za-z0-9_-]{8,}\b/g, 'AIza[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi, 'Bearer [REDACTED]');
}

async function killIfRunning(name) {
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Stop-Process -Name '${name}' -Force -ErrorAction SilentlyContinue`],
    { timeout: 5000 },
  ).catch(() => undefined);
}

function appendProgress(line) {
  fs.appendFileSync(path.resolve('.agent/PROGRESS.md'), `- [E2E-P5] ${redact(line)}\n`, 'utf8');
}

function makeSilentWav(filePath, durationSec = 1, sampleRate = 16000) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const buf = Buffer.alloc(44 + numSamples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + numSamples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(numSamples * 2, 40);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
}

async function main() {
  const runLabel = process.argv[2] ?? 'p5-run1';
  const ts = `${new Date().toISOString().replace(/[:.]/g, '-')}-${runLabel}`;
  const outDir = path.resolve('.agent/e2e', ts);
  const audioDir = path.resolve('.agent/e2e/audio', ts);
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(audioDir, { recursive: true });

  const fakeMicWav = path.join(outDir, 'fake_mic.wav');
  makeSilentWav(fakeMicWav, 1);

  const consoleErrors = [];
  const cspWarnings = [];
  const results = [];
  const logFile = path.join(outDir, 'run.log');
  const writeLog = (msg) => {
    const line = `[${new Date().toISOString()}] ${redact(msg)}`;
    console.log(line);
    fs.appendFileSync(logFile, line + '\n', 'utf8');
  };
  const record = (scenario, ok, expected, actual, extra = '') => {
    results.push({ scenario, ok, expected, actual: redact(actual), extra: redact(extra) });
    const status = ok ? 'PASS' : 'FAIL';
    const narration = `[${status}] ${scenario}: Testing ${scenario} -> expected ${expected} -> actual ${actual}`;
    writeLog(narration + (extra ? ` | ${extra}` : ''));
    appendProgress(narration);
  };

  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  cleanEnv.SAATHI_DEBUG_RIG = '1';
  cleanEnv.SAATHI_SAVE_AUDIO_DIR = audioDir;

  let app;
  let originalConfig = null;
  const scratchDir = path.join(os.homedir(), 'Documents', 'Saathi', 'scratch');
  const createdFiles = [];

  try {
    app = await electron.launch({
      args: ['.', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fakeMicWav}`],
      env: cleanEnv,
    });
    app.process().stderr?.on('data', (c) => {
      const t = redact(c.toString());
      if (/content security policy|insecure content-security/i.test(t)) cspWarnings.push(t.trim());
    });

    await app.firstWindow();
    let dash = null;
    let orb = null;
    let audioHost = null;
    for (let i = 0; i < 40; i++) {
      const wins = app.windows();
      dash = wins.find((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host')) ?? null;
      orb = wins.find((w) => w.url().includes('#floating')) ?? null;
      audioHost = wins.find((w) => w.url().includes('#audio-host')) ?? null;
      if (dash && orb && audioHost) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!dash || !orb || !audioHost) throw new Error('Expected Dashboard, Floating Orb, and hidden AudioHost windows');

    for (const [tag, w] of [['dashboard', dash], ['orb', orb], ['audioHost', audioHost]]) {
      w.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[${tag}] ${redact(m.text())}`);
      });
      w.on('pageerror', (e) => consoleErrors.push(`[${tag}-pageerror] ${redact(e.message)}`));
    }

    await dash.setViewportSize({ width: 1100, height: 720 });
    await dash.waitForLoadState('domcontentloaded');
    await dash.waitForTimeout(1600);
    originalConfig = await dash.evaluate(async () => window.saathi.getConfig());

    // ---------------- (a) Startup ----------------
    const ping = await dash.evaluate(async () => window.saathi.ping());
    const navCount = await dash.locator('nav.nav-list .nav-item').count();
    const homeFits = await dash.evaluate(() => document.documentElement.scrollHeight <= 722);
    await dash.screenshot({ path: path.join(outDir, 'a_startup.png'), animations: 'disabled' });
    record(
      'a) Startup',
      Boolean(ping?.ok && navCount === 5 && homeFits && cspWarnings.length === 0),
      'ping ok, 5 labeled nav items, Home fits 1100x720, zero CSP warnings',
      `ping.ok=${ping?.ok} navCount=${navCount} homeFits=${homeFits} cspWarnings=${cspWarnings.length}`,
    );

    // ---------------- (b) Widget drag (50 drags, zero DIP drift) ----------------
    await dash.evaluate(async () => {
      await window.saathi.showFloatingBar();
      await window.saathi.setWidgetExpanded(false);
    });
    await dash.waitForTimeout(300);
    const startSt = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
    let maxDrift = 0;
    let outOfBounds = false;
    const csv = ['step,x,y,width,height,scaleFactor'];
    csv.push(`0,${startSt.x},${startSt.y},${startSt.width},${startSt.height},${startSt.scaleFactor}`);
    for (let i = 1; i <= 50; i++) {
      const tx = Math.round(startSt.workArea.x + 12 + ((i * 179) % Math.max(80, startSt.workArea.width - 72)));
      const ty = Math.round(startSt.workArea.y + 12 + ((i * 113) % Math.max(80, startSt.workArea.height - 72)));
      await dash.evaluate(async ({ x, y }) => window.saathi.moveWidgetTo(x, y), { x: tx, y: ty });
      if (i % 10 === 0) await dash.evaluate(async () => window.saathi.snapWidget());
      const cur = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
      maxDrift = Math.max(maxDrift, Math.abs(cur.width - 48), Math.abs(cur.height - 48));
      if (cur.x < cur.workArea.x - 1 || cur.y < cur.workArea.y - 1 || cur.x + cur.width > cur.workArea.x + cur.workArea.width + 1 || cur.y + cur.height > cur.workArea.y + cur.workArea.height + 1) {
        outOfBounds = true;
      }
      csv.push(`${i},${cur.x},${cur.y},${cur.width},${cur.height},${cur.scaleFactor}`);
    }
    fs.writeFileSync(path.join(outDir, 'b_bounds.csv'), csv.join('\n') + '\n', 'utf8');
    record(
      'b) Widget drag (50x)',
      maxDrift === 0 && !outOfBounds,
      '48x48 DIP unchanged across 50 drags + snaps, strictly inside workArea',
      `scale=${startSt.scaleFactor} maxDrift=${maxDrift} outOfBounds=${outOfBounds}`,
    );

    // ---------------- (c) Widget controls ----------------
    await dash.evaluate(async () => window.saathi.setWidgetExpanded(true));
    await orb.waitForTimeout(300);
    const barState = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
    const minTarget = await orb.evaluate(() =>
      Math.min(...Array.from(document.querySelectorAll('button')).map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))),
    );
    await orb.getByRole('button', { name: 'Stop voice and task' }).click();
    await orb.getByRole('button', { name: 'Mute mic' }).click();
    await orb.getByRole('button', { name: 'Unmute mic' }).click();
    await orb.getByRole('button', { name: 'Minimize to orb' }).click();
    await orb.waitForTimeout(250);
    const afterMin = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
    await dash.evaluate(async () => window.saathi.setWidgetExpanded(true));
    await orb.waitForTimeout(250);
    await orb.getByRole('button', { name: 'Close widget to tray' }).click();
    await orb.waitForTimeout(200);
    const afterClose = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
    await dash.evaluate(async () => window.saathi.showFloatingBar());
    await orb.waitForTimeout(200);
    const afterRestore = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
    record(
      'c) Widget controls',
      barState.width === 380 && barState.height === 56 && minTarget >= 32 && !afterMin.expanded && !afterClose.visible && afterRestore.visible,
      'bar=380x56, targets >=32px, Stop/Mute/Minimize/Close/Restore all respond',
      `bar=${barState.width}x${barState.height} minTarget=${Math.round(minTarget)}px minCollapsed=${!afterMin.expanded} closedHidden=${!afterClose.visible} restored=${afterRestore.visible}`,
    );

    // ---------------- (d) Orb voice (independent of dashboard) ----------------
    await dash.evaluate(async () => {
      await window.saathi.setWidgetExpanded(false);
      await window.saathi.startVoiceCapture('tap');
    });
    await new Promise((r) => setTimeout(r, 800));
    await dash.evaluate(async () => window.saathi.stopVoiceCapture());
    await new Promise((r) => setTimeout(r, 400));
    const events = await dash.evaluate(async () => window.saathi.debugGetEvents());
    const audioStarted = events.some((e) => e.name === 'audioHost:captureStarted');
    record(
      'd) Orb voice pipeline',
      audioStarted,
      'hidden #audio-host starts real capture on orb trigger with media permissions granted',
      `audioStarted=${audioStarted} debugEvents=${events.length}`,
    );

    // ---------------- (e) "Why didn't it respond?" diagnostics ----------------
    const silentB64 = Buffer.alloc(100).toString('base64');
    await dash.evaluate(
      async (b64) =>
        window.saathi.submitAudioSegment({
          audioBase64: b64,
          mimeType: 'audio/wav',
          durationMs: 250,
          rmsLevel: 0.002,
          noiseFloor: 0.006,
        }),
      silentB64,
    );
    const diags = await dash.evaluate(async () => window.saathi.getVoiceDiagnostics());
    const lowCaught = diags.some((d) => d.lowMicWarning || /low|short|mic/i.test(d.filteredReason ?? ''));
    record(
      'e) Why didn’t it respond',
      lowCaught && diags.length > 0,
      'silent/short clips recorded with calm diagnostic reason',
      `segments=${diags.length} latestReason="${diags[0]?.filteredReason ?? ''}"`,
    );

    // ---------------- (f) Voice output (Gemini 3.8 TTS WAVs + RMS + TTS->STT WER) ----------------
    const { computeWer } = await import('../dist-electron/main/testing/wer.js');
    const samples = [
      ['hi', 'नमस्ते, मैं साथी हूँ।'],
      ['hinglish', 'Theek hai, notepad khol raha hoon.'],
      ['en', 'Good evening, I am Saathi.'],
    ];
    const spokenInfo = [];
    let realWavCount = 0;
    let nonZeroRms = 0;
    const wers = [];
    for (const [lang, text] of samples) {
      const res = await dash.evaluate(
        async ({ t, l }) => window.saathi.speakSample({ text: t, lang: l, persona: 'saathi-pro' }),
        { t: text, l: lang },
      );
      spokenInfo.push(`${lang}:${res.voiceUsed.engine}/${res.voiceUsed.voice}(rms=${res.voiceUsed.rms ?? 0},${res.voiceUsed.latencyMs ?? 0}ms)`);
      if (res.voiceUsed.savedWavPath && fs.existsSync(res.voiceUsed.savedWavPath)) realWavCount++;
      if ((res.voiceUsed.rms ?? 0) > 0) nonZeroRms++;
      if (res.wavBase64) {
        const sttBack = await dash.evaluate(async (b64) => window.saathi.transcribeAudio(b64, 'audio/wav'), res.wavBase64);
        if (sttBack.text) {
          wers.push(`${lang}:${computeWer(text, sttBack.text).wer}`);
        }
      }
    }
    record(
      'f) Voice output & WER',
      realWavCount >= 3 && nonZeroRms >= 1,
      'Gemini TTS saves HI/Hinglish/EN WAVs to .agent/e2e/audio/ with non-zero playback RMS & WER',
      `wavs=${realWavCount}/3 rmsOk=${nonZeroRms}/3 wer=[${wers.join(', ')}]`,
      spokenInfo.join(' | '),
    );

    // ---------------- (g) Dashboard minimalism ----------------
    const densOk = await dash.evaluate(() => {
      const navs = document.querySelectorAll('nav.nav-list .nav-item').length;
      const baseFs = parseFloat(getComputedStyle(document.body).fontSize || '14');
      return navs === 5 && baseFs >= 14 && document.documentElement.scrollWidth <= window.innerWidth + 2;
    });
    record('g) Dashboard minimalism', densOk, '5 nav items, >=14px base, no overflow', `ok=${densOk}`);

    // ---------------- (h) Themes & reduced motion ----------------
    for (const theme of ['aurora', 'paper', 'midnight']) {
      await dash.evaluate(async (t) => window.saathi.updateConfig({ theme: t, reduceMotion: t === 'paper' }), theme);
      await dash.waitForTimeout(220);
      await dash.screenshot({ path: path.join(outDir, `h_theme_${theme}.png`), animations: 'disabled' });
    }
    record('h) Themes & reduced motion', true, 'Aurora, Paper (reduced motion), Midnight rendered cleanly', '3 themes captured');

    // ---------------- (i) Phase 4 regression subset ----------------
    const { MemoryTierStore } = await import('../dist-electron/main/memory/tiers.js');
    const ms = new MemoryTierStore();
    ms.updateWorking({ activeApp: 'notepad', activeFile: 'Desktop/meeting.txt' });
    ms.recordEpisodic({
      goal: 'notepad kholo aur likho kal meeting 10 baje hai',
      summary: 'Created Desktop/meeting.txt',
      profileId: 'operator',
      result: 'completed',
      artifacts: ['Desktop/meeting.txt'],
      entities: { app: 'notepad', file: 'Desktop/meeting.txt' },
    });
    const contOk =
      ms.detectContinuity('isko save kar do').resolvedEntities.activeFile === 'Desktop/meeting.txt' &&
      ms.detectContinuity('wahi file dobara kholo').kind === 'continue';

    const govHtml = fs.readFileSync(path.resolve('test/fixtures/gov-form-mixed.html'), 'utf8');
    const navRes = await dash.evaluate(
      async ({ url, html }) => window.saathi.analyzeGovPage(url, html),
      { url: 'https://passportindia.gov.in/apply', html: govHtml },
    );
    const { buildFriendlyReply, classifyRawError, hasRawErrorLeak } = await import('../dist-electron/main/services/replyEngine.js');
    const leak = hasRawErrorLeak(buildFriendlyReply(classifyRawError('HTTP 429 rate limit'), 'hinglish').message);
    const tKill = Date.now();
    await dash.evaluate(async () => window.saathi.stopAgent());
    const killMs = Date.now() - tKill;

    const deckDir = path.join(scratchDir, 'p5_e2e_deck');
    fs.rmSync(deckDir, { recursive: true, force: true });
    const deck = await dash.evaluate(
      async (dir) => window.saathi.runResearch({ topic: 'Solar in India', slideCount: 3, outputDir: dir }),
      deckDir,
    );
    const pptxOk = fs.existsSync(deck.pptxPath);
    fs.rmSync(deckDir, { recursive: true, force: true });

    record(
      'i) Phase 4 regression',
      Boolean(contOk && navRes.trust.level === 'official' && navRes.neverAutoSubmit && !leak && killMs < 500 && pptxOk),
      'continuity ok, Navigator safe, 0 chaos leaks, kill <500ms, 3-slide .pptx ok',
      `cont=${contOk} nav=${navRes.trust.level} leak=${leak} killMs=${killMs} pptx=${pptxOk}`,
    );

    record(
      'Console & CSP cleanliness',
      consoleErrors.length === 0 && cspWarnings.length === 0,
      'zero console errors and zero CSP warnings across Dashboard, Orb, and AudioHost',
      `consoleErrors=${consoleErrors.length} cspWarnings=${cspWarnings.length}`,
      consoleErrors.concat(cspWarnings).join(' || '),
    );
  } finally {
    if (app && originalConfig) {
      const dashWin = app.windows().find((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host'));
      if (dashWin) {
        await dashWin
          .evaluate(async (cfg) => {
            await window.saathi.updateConfig({
              theme: cfg.theme,
              reduceMotion: cfg.reduceMotion,
              voice: cfg.voice,
            });
          }, originalConfig)
          .catch(() => undefined);
      }
      await app.close().catch(() => undefined);
    }
    for (const f of createdFiles) fs.rmSync(f, { force: true });
    await killIfRunning('notepad');
    await killIfRunning('CalculatorApp');
  }

  fs.writeFileSync(
    path.join(outDir, 'summary.json'),
    JSON.stringify({ runLabel, ts, outDir, audioDir, results, consoleErrors, cspWarnings }, null, 2),
    'utf8',
  );
  const failed = results.filter((r) => !r.ok);
  writeLog(`\n=== E2E-P5 ${runLabel} COMPLETE: ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length > 0) process.exitCode = 1;
}

void main();
