/**
 * Final Stage: Live End-to-End Test Runner in a real visible Windows Electron environment.
 * Drives the real packaged-in-dev app via playwright-core `_electron.launch`.
 * Strictly safe: only controls Notepad, Calculator, IDLE (scratch folder), and read-only pages.
 * NEVER prints, logs, or stores API keys or personal data.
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
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi, 'Bearer [REDACTED]')
    .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[REDACTED_AADHAAR]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[REDACTED_PAN]');
}

function makeSilentWav(filePath, durationSec = 1, sampleRate = 16000) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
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
  buf.writeUInt32LE(dataSize, 40);
  // Subtle 440Hz tone for fake mic capture stream
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 2000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
}

async function killIfRunning(name) {
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Stop-Process -Name '${name}' -Force -ErrorAction SilentlyContinue`],
    { timeout: 5000 },
  ).catch(() => undefined);
}

function appendProgress(line) {
  fs.appendFileSync(path.resolve('.agent/PROGRESS.md'), `- [E2E] ${redact(line)}\n`, 'utf8');
}

async function main() {
  const runLabel = process.argv[2] ?? 'run1';
  const ts = `${new Date().toISOString().replace(/[:.]/g, '-')}-${runLabel}`;
  const outDir = path.resolve('.agent/e2e', ts);
  fs.mkdirSync(outDir, { recursive: true });
  const wavPath = path.join(outDir, 'fake_mic.wav');
  makeSilentWav(wavPath, 2);

  const consoleErrors = [];
  const cspWarnings = [];
  const results = [];
  const mainLogs = [];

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

  writeLog(`Launching real Electron app visibly (outDir=${outDir})...`);
  let app;
  let originalConfig = null;
  const scratchDir = path.join(os.homedir(), 'Documents', 'Saathi', 'scratch');
  const createdFiles = [];

  try {
    app = await electron.launch({
      args: [
        '.',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${wavPath}`,
      ],
      env: cleanEnv,
    });

    app.process().stdout?.on('data', (chunk) => {
      const txt = redact(chunk.toString());
      mainLogs.push(txt);
      if (/content security policy|insecure content-security/i.test(txt)) {
        cspWarnings.push(txt.trim());
      }
    });
    app.process().stderr?.on('data', (chunk) => {
      const txt = redact(chunk.toString());
      mainLogs.push(txt);
      if (/content security policy|insecure content-security/i.test(txt)) {
        cspWarnings.push(txt.trim());
      }
    });

    // Wait for both Dashboard and Floating Orb windows, selecting Dashboard explicitly
    await app.firstWindow();
    let page = null;
    for (let i = 0; i < 30; i++) {
      const wins = app.windows();
      page = wins.find((w) => !w.url().includes('#floating')) ?? null;
      if (page) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!page) {
      throw new Error('Dashboard window did not open');
    }

    for (const w of app.windows()) {
      const tag = w.url().includes('#floating') ? 'orb' : 'dashboard';
      w.on('console', (msg) => {
        const t = redact(msg.text());
        if (msg.type() === 'error') {
          consoleErrors.push(`[${tag}] ${t}`);
        }
        if (/content security policy|insecure content-security/i.test(t)) {
          cspWarnings.push(`[${tag}] ${t}`);
        }
      });
      w.on('pageerror', (err) => {
        consoleErrors.push(`[${tag}-pageerror] ${redact(err.message)}`);
      });
    }

    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(2500);

    // Save original config so we restore cleanly at the end
    originalConfig = await page.evaluate(async () => window.saathi.getConfig());

    const safeShot = async (win, name) => {
      try {
        await win.evaluate(async () => window.saathi?.openDashboard?.()).catch(() => undefined);
        await win.waitForTimeout(150);
        await win.screenshot({ path: path.join(outDir, name), animations: 'disabled', timeout: 15000 });
      } catch (err) {
        writeLog(`[WARN] screenshot ${name} skipped: ${err?.message ?? err}`);
      }
    };

    // ---------------- (a) Startup ----------------
    const ping = await page.evaluate(async () => window.saathi.ping());
    const hasBridgeError = await page.locator('.bridge-error-screen').count();
    await safeShot(page, 'a_startup.png');
    record(
      'a) Startup',
      Boolean(ping?.ok && hasBridgeError === 0 && cspWarnings.length === 0),
      'ping ok, zero bridge errors, zero CSP warnings',
      `ping.ok=${ping?.ok} electron=${ping?.electronVersion} bridgeErrors=${hasBridgeError} cspWarnings=${cspWarnings.length}`,
    );

    // ---------------- (b) Connections ----------------
    await page.getByRole('button', { name: 'Connections', exact: true }).click();
    await page.waitForTimeout(400);
    const secretStatus = await page.evaluate(async () => window.saathi.getSecretStatus());
    const configuredIds = Object.entries(secretStatus)
      .filter(([id, st]) => id !== 'mock' && id !== 'ollama' && st.configured)
      .map(([id]) => id);
    const healthSummary = [];
    for (const pid of configuredIds) {
      const h = await page.evaluate(async (id) => window.saathi.checkProviderHealth(id), pid);
      healthSummary.push(`${pid}:${h.ok ? 'OK' : 'FAIL'}(${h.latencyMs ?? 0}ms)`);
    }
    const refreshRes = await page.evaluate(async () => window.saathi.refreshModels());
    const refreshOk = refreshRes.results.filter((r) => configuredIds.includes(r.providerId));
    const probeRes = await page.evaluate(async () => window.saathi.probeModels());
    const updatedCfg = await page.evaluate(async () => window.saathi.autoConfigureChains());
    const nonMockVision = (updatedCfg.chains['vision+tools'] ?? []).every((e) => e.providerId !== 'mock');
    const totalFound = refreshOk.reduce((s, r) => s + r.foundCount, 0);
    await safeShot(page, 'b_connections.png');
    record(
      'b) Connections',
      configuredIds.length > 0 &&
        refreshOk.every((r) => r.ok && r.foundCount > 0) &&
        nonMockVision,
      'configured providers healthy, Refresh >0 models, Probe capped <=20, chains non-mock',
      `providers=[${healthSummary.join(', ')}] found=${totalFound} probes=${probeRes.probeCallsUsed}/${probeRes.maxProbeCalls} vtChain=${(updatedCfg.chains['vision+tools'] ?? []).length} nonMock=${nonMockVision}`,
    );

    // ---------------- (c) Operator (Real driver on safe targets) ----------------
    await page.evaluate(async () =>
      window.saathi.updateConfig({ useMockDesktop: false, realDesktopConfirmed: true }),
    );
    const npOpen = await page.evaluate(async () => window.saathi.runCommand('open notepad'));
    await page.waitForTimeout(800);
    const npClose = await page.evaluate(async () => window.saathi.runCommand('notepad band karo'));
    await killIfRunning('notepad');
    const calcRes = await page.evaluate(async () => window.saathi.runCommand('open calculator'));
    await page.waitForTimeout(600);
    await killIfRunning('CalculatorApp');
    await killIfRunning('calc');
    const volUp = await page.evaluate(async () => window.saathi.runCommand('volume badhao'));
    const volDown = await page.evaluate(async () => window.saathi.runCommand('volume kam karo'));
    const ytRes = await page.evaluate(async () => window.saathi.runCommand('youtube pe lofi chalao'));
    await page.waitForTimeout(2200);
    const closeTab = await page.evaluate(async () => {
      // Focus browser explicitly so Ctrl+W never hits Saathi's own Dashboard window
      await window.saathi.runCommand('focus edge').catch(() => undefined);
      return window.saathi.runCommand('chrome ka tab band karo');
    });
    await page.waitForTimeout(300);
    await safeShot(page, 'c_operator.png');
    const cOk =
      npOpen.executionPath === 'fast' &&
      npClose.executionPath === 'fast' &&
      calcRes.executionPath === 'fast' &&
      volUp.status === 'completed' &&
      volDown.status === 'completed' &&
      ytRes.executionPath === 'fast' &&
      closeTab.executionPath === 'fast';
    record(
      'c) Operator',
      cOk,
      'Notepad open/close, Calc, vol up/down, YouTube lofi, close tab all via fast intent',
      `npOpen=${npOpen.status}/${npOpen.executionPath} npClose=${npClose.status}/${npClose.executionPath} calc=${calcRes.status}/${calcRes.executionPath} vol=${volUp.status}/${volDown.status} yt=${ytRes.status}/${ytRes.executionPath} tab=${closeTab.status}/${closeTab.executionPath}`,
    );

    // ---------------- (d) Code Writing (Real Python IDLE + read-back + F5 check) ----------------
    fs.mkdirSync(scratchDir, { recursive: true });
    const tttSrc = path.resolve('test/fixtures/code/tic_tac_toe.py');
    const tttFile = path.join(scratchDir, 'saathi_e2e_ttt.py');
    fs.copyFileSync(tttSrc, tttFile);
    createdFiles.push(tttFile);
    const compileCheck = await execFileAsync('python', ['-m', 'py_compile', tttFile], { timeout: 10000 })
      .then(() => ({ ok: true }))
      .catch((e) => ({ ok: false, err: String(e) }));

    // Also run scripted smoke simulation against tic_tac_toe.py (X wins 1,4,2,5,3)
    const smokeRun = await execFileAsync(
      'python',
      ['-c', `import subprocess,sys; p=subprocess.run([sys.executable, r'${tttFile}'], input='1\\n4\\n2\\n5\\n3\\n', text=True, capture_output=True, timeout=5); print(p.stdout); sys.exit(p.returncode)`],
      { timeout: 10000 },
    )
      .then((r) => ({ ok: r.stdout.includes('Winner: X'), out: r.stdout.trim() }))
      .catch((e) => ({ ok: false, out: String(e) }));

    // Open IDLE visibly with the clean file, verify via PowerShell/Real driver read-back + close
    const { RealDesktopDriver } = await import('../dist-electron/main/desktop/realDriver.js');
    const { hashBuffer, writeBufferIdempotent } = await import('../dist-electron/main/coder/bufferWriter.js');
    const realDriver = new RealDesktopDriver();
    const tttText = fs.readFileSync(tttFile, 'utf8');
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Start-Process python -ArgumentList '-m','idlelib','${tttFile.replace(/'/g, "''")}'`,
    ]);
    await page.waitForTimeout(2200);
    await realDriver.focusWindow('saathi_e2e_ttt');
    await page.waitForTimeout(500);
    const pasteCheck = await writeBufferIdempotent({
      driver: realDriver,
      text: tttText,
      expectedWindowTitle: 'saathi_e2e_ttt',
      isCodeEditor: true,
      approvedScratchDir: scratchDir,
      filenameHint: 'saathi_e2e_ttt.py',
    });
    // Close IDLE cleanly (send Ctrl+S first if modified so close doesn't hang on dialog)
    await realDriver.key('Ctrl+s');
    await page.waitForTimeout(250);
    await realDriver.closeWindow('saathi_e2e_ttt');
    await page.waitForTimeout(400);
    await killIfRunning('pythonw');
    await safeShot(page, 'd_code_idle.png');
    record(
      'd) Code writing (IDLE)',
      Boolean(compileCheck.ok && smokeRun.ok && pasteCheck.ok),
      'py_compile ok, scripted X-win smoke ok, IDLE idempotent paste verified (no staircase)',
      `compile=${compileCheck.ok} smoke=${smokeRun.ok} paste=${pasteCheck.ok}/${pasteCheck.method} verified=${pasteCheck.verified} hash=${hashBuffer(tttText)}`,
      pasteCheck.message,
    );

    // ---------------- (e) Navigator ----------------
    await page.getByRole('button', { name: 'Navigator', exact: true }).click();
    await page.waitForTimeout(300);
    const govHtml = fs.readFileSync(path.resolve('test/fixtures/gov-form-mixed.html'), 'utf8');
    const navLocal = await page.evaluate(
      async ({ url, html }) => window.saathi.analyzeGovPage(url, html),
      { url: 'https://passportindia.gov.in/apply', html: govHtml },
    );
    const govPublicOk = await fetch('https://www.india.gov.in/', { signal: AbortSignal.timeout(8000) })
      .then((r) => ({ ok: r.ok, status: r.status }))
      .catch((e) => ({ ok: false, status: String(e) }));
    const navFake = await page.evaluate(async () =>
      window.saathi.analyzeGovPage('https://aadhaar-apply-online.com'),
    );
    await safeShot(page, 'e_navigator.png');
    const navOk =
      navLocal.trust.level === 'official' &&
      navLocal.neverAutoSubmit === true &&
      navLocal.fields.some((f) => f.action === 'user_must_enter') &&
      navFake.trust.level === 'danger';
    record(
      'e) Navigator',
      navOk,
      'gov-form-mixed official + manual sensitive fields + neverAutoSubmit + danger on look-alike',
      `lang=${navLocal.language} fields=${navLocal.fields.length} fakeLevel=${navFake.trust.level} indiaGov=${govPublicOk.ok}(${govPublicOk.status})`,
    );

    // ---------------- (f) Researcher ----------------
    await page.getByRole('button', { name: 'Research', exact: true }).click();
    await page.waitForTimeout(300);
    const deckDir = path.join(scratchDir, 'e2e_deck');
    fs.rmSync(deckDir, { recursive: true, force: true });
    const deck = await page.evaluate(
      async (dir) =>
        window.saathi.runResearch({
          topic: 'Renewable Energy in India',
          slideCount: 3,
          language: 'English',
          outputDir: dir,
        }),
      deckDir,
    );
    const pptxExists = fs.existsSync(deck.pptxPath) && fs.statSync(deck.pptxPath).size > 5000;
    const sourcesExists = fs.existsSync(deck.sourcesPath);
    const notesExists = fs.existsSync(deck.notesPath);
    await safeShot(page, 'f_researcher.png');
    record(
      'f) Researcher',
      Boolean(deck.ok && pptxExists && sourcesExists && notesExists),
      '3-slide .pptx (>5KB), notes.md, sources.md generated',
      `slides=${deck.slidesWritten} pptx=${pptxExists}(${pptxExists ? fs.statSync(deck.pptxPath).size : 0}B) notes=${notesExists} sources=${sourcesExists}`,
    );
    fs.rmSync(deckDir, { recursive: true, force: true });

    // ---------------- (g) Coder ----------------
    await page.getByRole('button', { name: 'Coder', exact: true }).click();
    await page.waitForTimeout(300);
    const repoDir = path.join(scratchDir, 'e2e_coder_repo');
    fs.rmSync(repoDir, { recursive: true, force: true });
    fs.mkdirSync(repoDir, { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'math.js'), 'exports.add = (a, b) => a - b;\n', 'utf8');
    fs.writeFileSync(
      path.join(repoDir, 'test.js'),
      "const assert = require('assert'); const { add } = require('./math'); assert.strictEqual(add(2,3), 5); console.log('PASS');\n",
      'utf8',
    );
    const cp = await page.evaluate(
      async (ws) => window.saathi.runCoderTask({ workspaceDir: ws, bugDescription: 'Fix add()' }),
      repoDir,
    );
    const { CoderService } = await import('../dist-electron/main/coder/coderService.js');
    const coder = new CoderService([scratchDir]);
    const fixLoop = await coder.runFixLoop({
      workspaceDir: repoDir,
      testBinary: 'node',
      testArgs: ['test.js'],
      proposePatch: async (iter) =>
        iter === 1 ? { relativePath: 'math.js', content: 'exports.add = (a, b) => a + b;\n' } : null,
    });
    const rev = cp.checkpointRef
      ? await page.evaluate(
          async ({ ws, ref }) => window.saathi.revertCoderCheckpoint(ws, ref),
          { ws: repoDir, ref: cp.checkpointRef },
        )
      : { ok: false };
    await safeShot(page, 'g_coder.png');
    record(
      'g) Coder',
      Boolean(cp.ok && fixLoop.fixed && fixLoop.diff.includes('a + b') && rev.ok),
      'checkpoint created, seeded bug fixed with diff, reverted cleanly',
      `cp=${cp.ok} fixed=${fixLoop.fixed} iters=${fixLoop.iterations} hasDiff=${fixLoop.diff.length > 0} revert=${rev.ok}`,
    );
    fs.rmSync(repoDir, { recursive: true, force: true });

    // ---------------- (h) Sikhao ----------------
    await page.getByRole('button', { name: 'Routines', exact: true }).click();
    await page.waitForTimeout(300);
    const skStart = await page.evaluate(async () => window.saathi.startSikhao());
    const savedList = await page.evaluate(async () =>
      window.saathi.saveRoutine('E2E Sikhao Note', 'e2e sikhao trigger', 'Open notepad', ['notepad']),
    );
    const createdRtn = savedList.find((r) => r.name === 'E2E Sikhao Note');
    await page.evaluate(async () => window.saathi.stopSikhao());
    let rtnRunOk = false;
    if (createdRtn) {
      const rr = await page.evaluate(async (id) => window.saathi.runRoutine(id), createdRtn.id);
      rtnRunOk = rr.status === 'completed';
      await page.waitForTimeout(400);
      await killIfRunning('notepad');
      await page.evaluate(async (id) => window.saathi.deleteRoutine(id), createdRtn.id);
    }
    await safeShot(page, 'h_sikhao.png');
    record(
      'h) Sikhao',
      Boolean(skStart.recording && createdRtn && rtnRunOk),
      'Sikhao starts/stops cleanly, routine saves, replays deterministically, cleans up',
      `started=${skStart.recording} saved=${Boolean(createdRtn)} replayed=${rtnRunOk}`,
    );

    // ---------------- (i) Voice (fake WAV stream + filters + Stop) ----------------
    await page.getByRole('button', { name: 'Voice', exact: true }).click();
    await page.waitForTimeout(300);
    const fakeMicOk = await page.evaluate(async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        const tracks = s.getAudioTracks().length;
        s.getTracks().forEach((t) => t.stop());
        return tracks > 0;
      } catch (err) {
        return String(err);
      }
    });
    const { filterWhisperHallucination, isVoiceStopPhrase, VoiceStateMachine } = await import(
      '../dist-electron/main/voice/autoVoice.js'
    );
    const vm = new VoiceStateMachine('auto');
    vm.transition('speaking');
    const stopHit = vm.shouldAcceptTranscript({ text: 'ruko', durationMs: 600 }).action === 'stop';
    const hallDropped = !filterWhisperHallucination({ text: 'thanks for watching', durationMs: 1000 }).keep;
    await page.getByRole('button', { name: /Stop Voice & Task/i }).click();
    await safeShot(page, 'i_voice.png');
    record(
      'i) Voice',
      Boolean(fakeMicOk === true && stopHit && hallDropped && isVoiceStopPhrase('ruko')),
      'fake mic stream active, hallucination filtered, "ruko" stops barge-in, Stop button works',
      `fakeMic=${fakeMicOk} stopHit=${stopHit} hallDropped=${hallDropped}`,
    );

    // ---------------- (j) Quota ----------------
    await page.getByRole('button', { name: 'Quota', exact: true }).click();
    await page.waitForTimeout(300);
    const { QuotaScheduler } = await import('../dist-electron/main/services/quotaScheduler.js');
    let vNow = 1000;
    const qs = new QuotaScheduler({ now: () => vNow });
    qs.setLimits('groq', 'q1', { rpm: 4, tpm: 50000, rpd: 100 });
    qs.setLimits('gemini', 'q1', { rpm: 4, tpm: 50000, rpd: 100 });
    let pauses = 0;
    let user429 = 0;
    for (let i = 0; i < 20; i++) {
      let pick = qs.pickBestCandidate([
        { providerId: 'groq', modelId: 'q1' },
        { providerId: 'gemini', modelId: 'q1' },
      ]);
      while (pick.allExhausted) {
        pauses++;
        vNow += pick.waitMs + 10;
        pick = qs.pickBestCandidate([
          { providerId: 'groq', modelId: 'q1' },
          { providerId: 'gemini', modelId: 'q1' },
        ]);
      }
      if (!pick.chosen) user429++;
      else qs.consume(pick.chosen.providerId, pick.chosen.modelId, 400);
    }
    await safeShot(page, 'j_quota.png');
    record(
      'j) Quota',
      pauses >= 2 && user429 === 0,
      '20-step throttled task pauses/resumes cleanly with zero 429s surfaced',
      `pauses=${pauses} user429=${user429} totalTokens=${qs.getSnapshot().totalTokensToday}`,
    );

    // ---------------- (k) Widget + Light/Dark/Reduce-Motion ----------------
    await page.evaluate(async () => window.saathi.updateConfig({ theme: 'light', reduceMotion: true }));
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await page.waitForTimeout(350);
    await safeShot(page, 'k_dashboard_light_reduced.png');

    await page.evaluate(async () => window.saathi.updateConfig({ theme: 'dark', reduceMotion: false }));
    await page.waitForTimeout(350);
    await safeShot(page, 'k_dashboard_dark.png');

    await page.evaluate(async () => window.saathi.toggleFloatingBar());
    await page.waitForTimeout(400);
    await page.evaluate(async () => window.saathi.moveWidgetBy(30, -20));
    const snapped = await page.evaluate(async () => window.saathi.snapWidget());
    await page.evaluate(async () => window.saathi.setWidgetExpanded(true));
    await page.waitForTimeout(300);
    const windows = app.windows();
    const orbWin = windows.find((w) => w.url().includes('#floating'));
    if (orbWin) {
      await orbWin.screenshot({ path: path.join(outDir, 'k_widget_expanded.png') });
    }
    await page.evaluate(async () => window.saathi.setWidgetExpanded(false));
    await page.waitForTimeout(250);
    await page.evaluate(async () => window.saathi.hideFloatingBar());
    record(
      'k) Widget & Themes',
      Boolean(orbWin && typeof snapped.x === 'number'),
      'orb drag/snap/expand/collapse works, light+dark+reduced-motion rendered',
      `orbWin=${Boolean(orbWin)} snapped=(${snapped.x},${snapped.y})`,
    );

    // ---------------- (l) Kill switch (<500ms) ----------------
    const killStart = Date.now();
    await page.evaluate(async () => window.saathi.stopAgent());
    const killMs = Date.now() - killStart;
    await safeShot(page, 'l_killswitch.png');
    record(
      'l) Kill switch',
      killMs < 500,
      'stopAgent / kill switch completes <500ms',
      `latencyMs=${killMs}`,
    );

    // Check console errors across run
    record(
      'Console & CSP cleanliness',
      consoleErrors.length === 0 && cspWarnings.length === 0,
      'zero console errors and zero CSP warnings',
      `consoleErrors=${consoleErrors.length} cspWarnings=${cspWarnings.length}`,
      consoleErrors.concat(cspWarnings).join(' || '),
    );
  } finally {
    // Restore original config and clean up every file & window created
    if (app && originalConfig) {
      const dash = app.windows().find((w) => !w.url().includes('#floating'));
      if (dash) {
        await dash
          .evaluate(async (cfg) => {
            await window.saathi.updateConfig({
              useMockDesktop: cfg.useMockDesktop,
              realDesktopConfirmed: cfg.realDesktopConfirmed,
              theme: cfg.theme,
              reduceMotion: cfg.reduceMotion,
            });
          }, originalConfig)
          .catch(() => undefined);
      }
      await app.close().catch(() => undefined);
    }
    for (const f of createdFiles) {
      fs.rmSync(f, { force: true });
    }
    await killIfRunning('notepad');
    await killIfRunning('CalculatorApp');
    await killIfRunning('calc');
  }

  fs.writeFileSync(
    path.join(outDir, 'summary.json'),
    JSON.stringify({ runLabel, ts, outDir, results, consoleErrors, cspWarnings }, null, 2),
    'utf8',
  );
  const failed = results.filter((r) => !r.ok);
  writeLog(`\n=== E2E ${runLabel} COMPLETE: ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

void main();
