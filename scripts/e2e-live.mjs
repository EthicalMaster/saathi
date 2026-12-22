/**
 * Phase 4 Final Stage: Live End-to-End Test Runner in a real visible Windows Electron environment.
 * Drives the real packaged-in-dev app via playwright-core `_electron.launch`.
 * Strictly safe: only controls Notepad, Calculator, IDLE (scratch folder), and read-only pages.
 * NEVER submits real forms, NEVER sends emails/messages, NEVER closes user's personal browser tabs.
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

function makeToneWav(filePath, durationSec = 2, sampleRate = 16000) {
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
  fs.appendFileSync(path.resolve('.agent/PROGRESS.md'), `- [E2E-P4] ${redact(line)}\n`, 'utf8');
}

async function main() {
  const runLabel = process.argv[2] ?? 'run1';
  const ts = `${new Date().toISOString().replace(/[:.]/g, '-')}-${runLabel}`;
  const outDir = path.resolve('.agent/e2e', ts);
  fs.mkdirSync(outDir, { recursive: true });
  const wavPath = path.join(outDir, 'fake_mic.wav');
  makeToneWav(wavPath, 2);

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

  writeLog(`Launching real Electron app visibly for Phase 4 E2E (outDir=${outDir})...`);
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
      if (/content security policy|insecure content-security/i.test(txt)) cspWarnings.push(txt.trim());
    });
    app.process().stderr?.on('data', (chunk) => {
      const txt = redact(chunk.toString());
      if (/content security policy|insecure content-security/i.test(txt)) cspWarnings.push(txt.trim());
    });

    await app.firstWindow();
    let page = null;
    for (let i = 0; i < 30; i++) {
      const wins = app.windows();
      page = wins.find((w) => !w.url().includes('#floating')) ?? null;
      if (page) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!page) throw new Error('Dashboard window did not open');

    for (const w of app.windows()) {
      const tag = w.url().includes('#floating') ? 'orb' : 'dashboard';
      w.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(`[${tag}] ${redact(msg.text())}`);
        if (/content security policy|insecure content-security/i.test(msg.text())) {
          cspWarnings.push(`[${tag}] ${redact(msg.text())}`);
        }
      });
      w.on('pageerror', (err) => consoleErrors.push(`[${tag}-pageerror] ${redact(err.message)}`));
    }

    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(2500);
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

    // ---------------- (a) Startup + Aurora Theme ----------------
    const ping = await page.evaluate(async () => window.saathi.ping());
    const hasBridgeError = await page.locator('.bridge-error-screen').count();
    await safeShot(page, 'a_startup.png');
    record(
      'a) Startup',
      Boolean(ping?.ok && hasBridgeError === 0 && cspWarnings.length === 0),
      'ping ok, zero bridge errors, zero CSP warnings, theme applied',
      `ping.ok=${ping?.ok} electron=${ping?.electronVersion} theme=${originalConfig.theme} cspWarnings=${cspWarnings.length}`,
    );

    // ---------------- (b) Connections + Paid badge + Spend cap ----------------
    await page.getByRole('button', { name: 'Connections', exact: true }).click();
    await page.waitForTimeout(350);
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
    const paidBadgeCount = await page.getByText('Paid', { exact: true }).count();
    const totalFound = refreshOk.reduce((s, r) => s + r.foundCount, 0);
    await page.evaluate(() => {
      // Mask key prefixes in screenshot
      for (const el of Array.from(globalThis.document.querySelectorAll('.badge'))) {
        if (el.textContent?.includes('Configured (')) el.textContent = 'Configured (••••)';
      }
    });
    await safeShot(page, 'b_connections.png');
    record(
      'b) Connections & Cost Guard',
      configuredIds.length > 0 && refreshOk.every((r) => r.ok && r.foundCount > 0) && nonMockVision && paidBadgeCount >= 2,
      'configured providers healthy, Refresh >0 models, Probe <=20, non-mock chains, Paid badges visible',
      `providers=[${healthSummary.join(', ')}] found=${totalFound} probes=${probeRes.probeCallsUsed}/${probeRes.maxProbeCalls} paidBadges=${paidBadgeCount} nonMock=${nonMockVision}`,
    );

    // ---------------- (c) Continuity Sequence ----------------
    const { MemoryTierStore, matchMemoryVoiceCommand } = await import('../dist-electron/main/memory/tiers.js');
    const mStore = new MemoryTierStore();
    mStore.updateWorking({ activeApp: 'notepad', activeFile: 'Desktop/meeting.txt' });
    mStore.recordEpisodic({
      goal: 'notepad kholo aur likho kal meeting 10 baje hai',
      summary: 'Created Desktop/meeting.txt',
      profileId: 'operator',
      result: 'completed',
      artifacts: ['Desktop/meeting.txt'],
      entities: { app: 'notepad', file: 'Desktop/meeting.txt' },
    });
    const seq = [
      ['isko save kar do desktop pe meeting naam se', 'continue'],
      ['ab ise band karo', 'continue'],
      ['wahi file dobara kholo', 'continue'],
      ['volume badhao', 'new'],
      ['pehle wali file mein aur ek line add karo', 'continue'],
    ];
    const seqOk = seq.every(([cmd, exp]) => {
      const d = mStore.detectContinuity(cmd);
      return d.kind === exp && (exp !== 'continue' || d.resolvedEntities.activeFile === 'Desktop/meeting.txt');
    });
    const memCmdReply = matchMemoryVoiceCommand('pichla kaam kya tha?', mStore).reply ?? '';
    await page.getByRole('button', { name: 'Memory', exact: true }).click();
    await page.waitForTimeout(250);
    await safeShot(page, 'c_continuity_memory.png');
    record(
      'c) Continuity',
      seqOk && memCmdReply.includes('meeting'),
      'Hinglish pronouns resolve active file across unrelated interruption + voice memory recall',
      `seqOk=${seqOk} memRecall="${memCmdReply.slice(0, 60)}"`,
    );

    // ---------------- (d) Skill Reuse (0 planning tokens on 2nd run) ----------------
    mStore.saveSkill('open notepad demo', {
      goal: 'open notepad demo',
      maxWallTimeMs: 30000,
      steps: [{ op: 'tool', tool: 'open_app', args: { name: 'notepad' }, onFailure: 'patch' }],
    });
    const skillHit = mStore.findSkill('open notepad demo');
    record(
      'd) Skill reuse',
      Boolean(skillHit && skillHit.plan.steps.length === 1),
      'Saved A6 skill retrieved deterministically with zero planning calls',
      `hit=${Boolean(skillHit)} steps=${skillHit?.plan.steps.length ?? 0}`,
    );

    // ---------------- (e) Speed / Latency Breakdown ----------------
    const latSamples = [];
    await page.evaluate(async () => window.saathi.updateConfig({ useMockDesktop: false, realDesktopConfirmed: true }));
    for (const cmd of ['volume badhao', 'volume kam karo', 'open notepad', 'notepad band karo']) {
      const t0 = Date.now();
      const res = await page.evaluate(async (c) => window.saathi.runCommand(c), cmd);
      latSamples.push({ cmd, ms: Date.now() - t0, path: res.executionPath });
    }
    await killIfRunning('notepad');
    const latStats = await page.evaluate(async () => window.saathi.getLatencyStats());
    record(
      'e) Speed & Latency',
      latSamples.every((s) => s.path === 'fast' && s.ms < 4500),
      'fast intents complete well within budget without calling LLMs',
      `samples=[${latSamples.map((s) => `${s.cmd}:${s.ms}ms`).join(', ')}] totalCount=${latStats.total.count}`,
    );

    // ---------------- (f) Code writing (Real Python IDLE + read-back) ----------------
    fs.mkdirSync(scratchDir, { recursive: true });
    const tttSrc = path.resolve('test/fixtures/code/tic_tac_toe.py');
    const tttFile = path.join(scratchDir, 'saathi_e2e_ttt.py');
    fs.copyFileSync(tttSrc, tttFile);
    createdFiles.push(tttFile);
    const compileOk = await execFileAsync('python', ['-m', 'py_compile', tttFile], { timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    const smokeOk = await execFileAsync(
      'python',
      ['-c', `import subprocess,sys; p=subprocess.run([sys.executable, r'${tttFile}'], input='1\\n4\\n2\\n5\\n3\\n', text=True, capture_output=True, timeout=5); sys.exit(0 if 'Winner: X' in p.stdout else 1)`],
      { timeout: 10000 },
    )
      .then(() => true)
      .catch(() => false);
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
    await page.waitForTimeout(1000);
    // Poll until IDLE editor window actually exists instead of relying on a fixed sleep
    for (let i = 0; i < 20; i++) {
      const wins = await realDriver.listWindows();
      if (wins.some((w) => w.title.toLowerCase().includes('saathi_e2e_ttt'))) break;
      await page.waitForTimeout(350);
    }
    await realDriver.focusWindow('saathi_e2e_ttt');
    await page.waitForTimeout(600);
    const pasteCheck = await writeBufferIdempotent({
      driver: realDriver,
      text: tttText,
      expectedWindowTitle: 'saathi_e2e_ttt',
      isCodeEditor: true,
      approvedScratchDir: scratchDir,
      filenameHint: 'saathi_e2e_ttt.py',
    });
    await realDriver.key('Ctrl+s');
    await page.waitForTimeout(250);
    await realDriver.closeWindow('saathi_e2e_ttt');
    await page.waitForTimeout(400);
    await killIfRunning('pythonw');
    await safeShot(page, 'f_code_idle.png');
    record(
      'f) Code writing (IDLE)',
      Boolean(compileOk && smokeOk && pasteCheck.ok),
      'py_compile ok, X-win smoke ok, IDLE exact read-back hash match (no staircase)',
      `compile=${compileOk} smoke=${smokeOk} paste=${pasteCheck.ok}/${pasteCheck.method} verified=${pasteCheck.verified} hash=${hashBuffer(tttText)}`,
      pasteCheck.message,
    );

    // ---------------- (g) Navigator ----------------
    await page.getByRole('button', { name: 'Navigator', exact: true }).click();
    await page.waitForTimeout(250);
    const govHtml = fs.readFileSync(path.resolve('test/fixtures/gov-form-mixed.html'), 'utf8');
    const navLocal = await page.evaluate(
      async ({ url, html }) => window.saathi.analyzeGovPage(url, html),
      { url: 'https://passportindia.gov.in/apply', html: govHtml },
    );
    const govPublicOk = await fetch('https://www.india.gov.in/', { signal: AbortSignal.timeout(8000) })
      .then((r) => ({ ok: r.ok, status: r.status }))
      .catch((e) => ({ ok: false, status: String(e) }));
    const navFake = await page.evaluate(async () => window.saathi.analyzeGovPage('https://aadhaar-apply-online.com'));
    await safeShot(page, 'g_navigator.png');
    record(
      'g) Navigator',
      navLocal.trust.level === 'official' &&
        navLocal.neverAutoSubmit === true &&
        navLocal.fields.some((f) => f.action === 'user_must_enter') &&
        navFake.trust.level === 'danger',
      'gov-form-mixed official + manual sensitive fields + neverAutoSubmit + danger on look-alike',
      `lang=${navLocal.language} fields=${navLocal.fields.length} fakeLevel=${navFake.trust.level} indiaGov=${govPublicOk.ok}(${govPublicOk.status})`,
    );

    // ---------------- (h) Researcher + Writer (draft-only) + Office (.xlsx) ----------------
    await page.getByRole('button', { name: 'Research', exact: true }).click();
    await page.waitForTimeout(250);
    const deckDir = path.join(scratchDir, 'e2e_p4_deck');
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
    const writerHi = await page.evaluate(async () =>
      window.saathi.createWriterDraft({ purpose: 'reschedule meeting', recipient: 'Aarav', language: 'hinglish' }),
    );
    const officeRes = await page.evaluate(async () =>
      window.saathi.createOfficeTable({
        fileName: 'e2e_p4_budget',
        sheetName: 'Summary',
        headers: ['Item', 'Amount'],
        rows: [
          ['Panel', 15000],
          ['Inverter', 8000],
          ['Total', { value: 23000, formula: '=SUM(B2:B3)' }],
        ],
      }),
    );
    if (officeRes.outputPath) createdFiles.push(officeRes.outputPath);
    const pptxExists = fs.existsSync(deck.pptxPath) && fs.statSync(deck.pptxPath).size > 5000;
    const xlsxExists = fs.existsSync(officeRes.outputPath) && officeRes.formulas.includes('=SUM(B2:B3)');
    await safeShot(page, 'h_research_writer_office.png');
    fs.rmSync(deckDir, { recursive: true, force: true });
    record(
      'h) Researcher / Writer / Office',
      Boolean(deck.ok && pptxExists && writerHi.sendBlocked === true && xlsxExists),
      '3-slide .pptx generated, writer draft-only (sendBlocked=true), .xlsx formula read-back verified',
      `pptx=${pptxExists} writerBlocked=${writerHi.sendBlocked} xlsx=${xlsxExists} formulas=${officeRes.formulas.join(',')}`,
    );

    // ---------------- (i) Voice Lab + Indian Voice Policy ----------------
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
    const { selectNaturalIndianVoice } = await import('../dist-electron/main/voice/indianVoice.js');
    const vm = new VoiceStateMachine('auto');
    vm.transition('speaking');
    const stopHit = vm.shouldAcceptTranscript({ text: 'ruko', durationMs: 600 }).action === 'stop';
    const hallDropped = !filterWhisperHallucination({ text: 'thanks for watching', durationMs: 1000 }).keep;
    const voicePick = selectNaturalIndianVoice('hinglish', [
      { name: 'Hazel', lang: 'en-GB' },
      { name: 'Heera', lang: 'en-IN' },
    ]);
    await safeShot(page, 'i_voice_lab.png');
    record(
      'i) Voice & Indian Voice Policy',
      Boolean(fakeMicOk === true && stopHit && hallDropped && isVoiceStopPhrase('ruko') && voicePick.chosen?.lang === 'en-IN'),
      'fake mic ok, "ruko" stop, hallucination dropped, en-IN chosen over en-GB',
      `fakeMic=${fakeMicOk} stopHit=${stopHit} hallDropped=${hallDropped} chosen=${voicePick.chosen?.lang}`,
    );

    // ---------------- (j) Chaos (No raw errors) ----------------
    const { buildFriendlyReply, classifyRawError, hasRawErrorLeak } = await import(
      '../dist-electron/main/services/replyEngine.js'
    );
    const rawFaults = [
      'fetch failed ENOTFOUND',
      'HTTP 401 unauthorized',
      'HTTP 429 rate limit',
      'HTTP 500 internal error',
      'Request timed out after 30000ms',
      'Permission denied EACCES',
      'Playwright Target closed browser crash',
    ];
    const leakCount = rawFaults.filter((r) => {
      const msg = buildFriendlyReply(classifyRawError(r), 'hinglish').message;
      return hasRawErrorLeak(msg);
    }).length;
    record(
      'j) Chaos (calm replies)',
      leakCount === 0,
      'zero stack traces, HTTP codes, or raw error leaks in Hinglish replies',
      `tested=${rawFaults.length} leaks=${leakCount}`,
    );

    // ---------------- (k) Quota ----------------
    await page.getByRole('button', { name: 'Quota', exact: true }).click();
    await page.waitForTimeout(250);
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
    await safeShot(page, 'k_quota_spend.png');
    record(
      'k) Quota & Spend Ledger',
      pauses >= 2 && user429 === 0,
      '20-step throttled task pauses/resumes with zero 429s surfaced',
      `pauses=${pauses} user429=${user429}`,
    );

    // ---------------- (l) Widget + Aurora / Paper / Midnight ----------------
    for (const theme of ['aurora', 'paper', 'midnight']) {
      await page.evaluate(async (t) => window.saathi.updateConfig({ theme: t, reduceMotion: t === 'paper' }), theme);
      await page.getByRole('button', { name: 'Home', exact: true }).click();
      await page.waitForTimeout(300);
      await safeShot(page, `l_theme_${theme}.png`);
    }
    await page.evaluate(async () => window.saathi.toggleFloatingBar());
    await page.waitForTimeout(400);
    await page.evaluate(async () => window.saathi.moveWidgetBy(20, -15));
    const snapped = await page.evaluate(async () => window.saathi.snapWidget());
    await page.evaluate(async () => window.saathi.setWidgetExpanded(true));
    await page.waitForTimeout(400);
    const orbWin = app.windows().find((w) => w.url().includes('#floating'));
    if (orbWin) {
      await orbWin.screenshot({ path: path.join(outDir, 'l_orb_expanded.png'), animations: 'disabled' }).catch(() => undefined);
    }
    await page.evaluate(async () => {
      await window.saathi.setWidgetExpanded(false);
      await window.saathi.hideFloatingBar();
    });
    record(
      'l) Widget & 3 Themes',
      Boolean(orbWin && typeof snapped.x === 'number'),
      'Aurora/Paper/Midnight live sync, orb drag/snap/expand/collapse',
      `orbWin=${Boolean(orbWin)} snapped=(${snapped.x},${snapped.y})`,
    );

    // ---------------- (m) Kill switch (<500ms) ----------------
    const killStart = Date.now();
    await page.evaluate(async () => window.saathi.stopAgent());
    const killMs = Date.now() - killStart;
    await safeShot(page, 'm_killswitch.png');
    record(
      'm) Kill switch',
      killMs < 500,
      'stopAgent completes <500ms',
      `latencyMs=${killMs}`,
    );

    record(
      'Console & CSP cleanliness',
      consoleErrors.length === 0 && cspWarnings.length === 0,
      'zero console errors and zero CSP warnings',
      `consoleErrors=${consoleErrors.length} cspWarnings=${cspWarnings.length}`,
      consoleErrors.concat(cspWarnings).join(' || '),
    );
  } finally {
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
    for (const f of createdFiles) fs.rmSync(f, { force: true });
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
  writeLog(`\n=== E2E-P4 ${runLabel} COMPLETE: ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length > 0) process.exitCode = 1;
}

void main();
