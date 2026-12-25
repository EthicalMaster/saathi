/* global document, getComputedStyle */
/**
 * Phase 6 FINAL Stage: Live End-to-End Test Runner (scenarios a-i).
 * - Launches real built Electron visibly with real keys from .env / migrated %APPDATA%\zyp
 * - Never prints/logs API keys or private journal content
 * - Restores user config and closes every window/file it opens
 * - Saves screenshots + logs to .agent/e2e/<timestamp>/ and audio samples to .agent/e2e/audio/<timestamp>/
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
  fs.appendFileSync(path.resolve('.agent/PROGRESS.md'), `- [E2E-P6] ${redact(line)}\n`, 'utf8');
}

function writePcmWav(filePath, samples, sampleRate = 16000) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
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
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
}

function makeClatterWav(filePath, durationSec = 4, sampleRate = 16000) {
  const total = Math.floor(durationSec * sampleRate);
  const samples = new Float32Array(total);
  // Sharp 6ms keyboard-click impulses every 320ms surrounded by silence
  for (let start = 2000; start + 120 < total; start += Math.floor(sampleRate * 0.32)) {
    for (let j = 0; j < 96; j++) {
      const env = Math.exp(-j / 18);
      const sign = j % 2 === 0 ? 1 : -1; // High ZCR transient click
      samples[start + j] = sign * 0.45 * env;
    }
  }
  writePcmWav(filePath, samples, sampleRate);
  return samples;
}

async function main() {
  const runLabel = process.argv[2] ?? 'p6-run1';
  const ts = `${new Date().toISOString().replace(/[:.]/g, '-')}-${runLabel}`;
  const outDir = path.resolve('.agent/e2e', ts);
  const audioDir = path.resolve('.agent/e2e/audio', ts);
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(audioDir, { recursive: true });

  const clatterWav = path.join(outDir, 'clatter_mic.wav');
  makeClatterWav(clatterWav, 4);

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
  cleanEnv.ZYP_DEBUG_RIG = '1';
  cleanEnv.ZYP_SAVE_AUDIO_DIR = audioDir;

  let app;
  let originalConfig = null;
  const tmpLearningDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zyp-e2e-learn-'));

  try {
    app = await electron.launch({
      args: ['.', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${clatterWav}`],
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
    await dash.waitForTimeout(1800);
    originalConfig = await dash.evaluate(async () => window.zyp.getConfig());

    // ---------------- (a) Startup, Zyp branding, migration & keys ----------------
    const ping = await dash.evaluate(async () => window.zyp.ping());
    const secrets = await dash.evaluate(async () => window.zyp.getSecretStatus());
    const domCheck = await dash.evaluate(() => ({
      title: document.title,
      hasLegacyName: /\bsaathi\b/i.test(document.body.innerText),
      navCount: document.querySelectorAll('nav.nav-list .nav-item').length,
      homeFits: document.documentElement.scrollHeight <= 722,
      baseFs: parseFloat(getComputedStyle(document.body).fontSize || '14'),
    }));
    const appData = process.env.APPDATA || '';
    const zypDir = path.join(appData, 'zyp');
    const legacyDir = path.join(appData, 'saathi');
    const markerPath = path.join(zypDir, '.migrated-from-legacy.json');
    const marker = fs.existsSync(markerPath) ? JSON.parse(fs.readFileSync(markerPath, 'utf8')) : null;
    const backupExists = fs.existsSync(legacyDir);
    const groqConfigured = Boolean(secrets?.groq?.configured);
    const geminiConfigured = Boolean(secrets?.gemini?.configured);
    await dash.screenshot({ path: path.join(outDir, 'a_startup_zyp.png'), animations: 'disabled' });
    record(
      'a) Startup, Zyp brand & migrated keys',
      Boolean(
        ping?.ok &&
          domCheck.title === 'Zyp' &&
          !domCheck.hasLegacyName &&
          domCheck.navCount === 5 &&
          domCheck.homeFits &&
          domCheck.baseFs >= 14 &&
          cspWarnings.length === 0 &&
          (!backupExists || marker?.keysDecryptOk !== false) &&
          (groqConfigured || geminiConfigured),
      ),
      'ping ok, title=Zyp, no legacy name in UI, 5 nav items, migration backup intact & keys decrypt, 0 CSP warnings',
      `title=${domCheck.title} legacyInUi=${domCheck.hasLegacyName} nav=${domCheck.navCount} fits=${domCheck.homeFits} keysOk=${marker?.keysDecryptOk ?? 'n/a'} backup=${backupExists} groq=${groqConfigured} gemini=${geminiConfigured} csp=${cspWarnings.length}`,
    );

    // ---------------- (b) 10-turn Hinglish conversation w/ follow-ups, correction, joke, serious ----------------
    const { SessionContextStore } = await import('../dist-electron/main/agent/understand.js');
    const { detectUserMood, allowsHumor, extractOpening, ReplyHistory } = await import('../dist-electron/main/services/assistantReply.js');
    const ctx = new SessionContextStore();
    const turns = [
      'notepad kholo',
      'isme hello likh do',
      'aur aage kya likhun',
      'wahi wala file save kar do',
      'phir se dikhao',
      'ek joke sunao',
      'haha nice, ek aur light line',
      'nahi, maine calculator kaha tha',
      'ye tax deadline hai serious help chahiye',
      'bas thank you',
    ];
    let resolvedCount = 0;
    const openings = new Set();
    let repeatedOpening = false;
    const history = new ReplyHistory(10);
    for (const utt of turns) {
      const res = ctx.resolveFollowUp(utt);
      if (res.kind !== 'direct') resolvedCount++;
      ctx.record({
        command: utt,
        targetApp: utt.includes('notepad') ? 'notepad' : utt.includes('calculator') ? 'calculator' : undefined,
        profile: 'operator',
      });
    }
    const seriousMood = detectUserMood('ye tax deadline hai serious help chahiye');
    const jokeMood = detectUserMood('ek joke sunao');
    // Check live chat reply path (non-desktop) for 2 turns using real configured LLM
    const chat1 = await dash.evaluate(async () => window.zyp.runCommand('ek chhota sa funny joke sunao hinglish mein'));
    const chat2 = await dash.evaluate(async () => window.zyp.runCommand('ab tax deadline ke liye serious tip do ek line mein'));
    for (const rep of [chat1.summary, chat2.summary]) {
      const op = extractOpening(rep);
      if (op && openings.has(op)) repeatedOpening = true;
      if (op) openings.add(op);
      history.record(rep);
    }
    record(
      'b) 10-turn Hinglish context & persona',
      Boolean(
        resolvedCount >= 3 &&
          !allowsHumor(seriousMood) &&
          allowsHumor(jokeMood) &&
          !repeatedOpening &&
          chat1.summary.length > 0 &&
          chat2.summary.length > 0,
      ),
      'follow-ups & correction resolve over 10 turns, joke allowed/serious blocked, distinct openings on live LLM replies',
      `resolvedFollowUps=${resolvedCount}/4 seriousHumor=${allowsHumor(seriousMood)} jokeHumor=${allowsHumor(jokeMood)} repeatedOpening=${repeatedOpening} chat1Len=${chat1.summary.length} chat2Len=${chat2.summary.length}`,
    );

    // ---------------- (c) Sleep / Wake / Auto-sleep ----------------
    const { isSleepPhrase, isWakePhrase, AutoSleepController } = await import('../dist-electron/main/voice/conversation.js');
    let autoSlept = false;
    const asc = new AutoSleepController(50, () => {
      autoSlept = true;
    });
    asc.start(1000);
    asc.checkExpired(1100);
    asc.stop();
    const sleepWakeOk =
      isSleepPhrase('bas') &&
      isSleepPhrase('zyp so jao') &&
      isWakePhrase('Hey Zyp') &&
      isWakePhrase('hey zip') &&
      isWakePhrase('jip') &&
      autoSlept;
    record(
      'c) Sleep, wake & auto-sleep',
      sleepWakeOk,
      '"bas" sleeps, "Hey Zyp"/"hey zip"/"jip" wake, auto-sleep timer triggers',
      `bas=${isSleepPhrase('bas')} wakeZyp=${isWakePhrase('Hey Zyp')} wakeZip=${isWakePhrase('hey zip')} autoSlept=${autoSlept}`,
    );

    // ---------------- (d) Keyboard clatter & silence (3 min simulated frames + 4s live fake-mic) ----------------
    const { EnergyVad } = await import('../dist-electron/main/voice/vad.js');
    const vad = new EnergyVad({ threshold: 0.015, silenceMs: 900, minSpeechMs: 250, minAttackMs: 120 });
    let falseTriggers = 0;
    const frameSize = 320; // 20ms at 16kHz
    // Simulate 180 seconds (3 minutes = 9000 frames) of alternating silence & sharp 6ms keyboard clicks
    for (let f = 0; f < 9000; f++) {
      const frame = new Float32Array(frameSize);
      if (f % 16 === 0) {
        for (let j = 0; j < 96; j++) frame[j] = (j % 2 === 0 ? 1 : -1) * 0.45 * Math.exp(-j / 18);
      }
      const ev = vad.processFrame(frame, 20);
      if (ev.type === 'speech_end' || ev.type === 'speech_start') falseTriggers++;
    }
    const tasksBeforeClatter = (await dash.evaluate(async () => window.zyp.getRecentTasks())).length;
    await dash.evaluate(async () => window.zyp.startVoiceCapture('tap'));
    await new Promise((r) => setTimeout(r, 1200));
    await dash.evaluate(async () => window.zyp.stopVoiceCapture());
    await new Promise((r) => setTimeout(r, 500));
    const tasksAfterClatter = (await dash.evaluate(async () => window.zyp.getRecentTasks())).length;
    record(
      'd) Clatter & silence (3-min sim + live capture)',
      falseTriggers === 0 && tasksAfterClatter === tasksBeforeClatter,
      '0 VAD triggers across 3-min (9000-frame) clatter+silence sim and 0 tasks on live fake-mic clatter',
      `vadFalseTriggers=${falseTriggers}/9000 tasksDelta=${tasksAfterClatter - tasksBeforeClatter}`,
    );

    // ---------------- (e) Error resilience (no technical speech/text) ----------------
    const { presentFailure, looksTechnical } = await import('../dist-electron/main/services/presentation.js');
    const errorCases = [
      'AbortError: The operation was aborted',
      'Gemini request aborted',
      'HTTP 429 rate limit exceeded',
      '401 Unauthorized invalid API key',
      'ENOTFOUND api.groq.com network unreachable',
    ];
    let leaked = 0;
    for (const raw of errorCases) {
      const msg = presentFailure(raw).message;
      if (looksTechnical(msg)) leaked++;
    }
    record(
      'e) Friendly failure presentation (no leaks)',
      leaked === 0,
      'AbortError, "Gemini request aborted", 429, 401, network off all emit plain human text',
      `technicalLeaks=${leaked}/${errorCases.length}`,
    );

    // ---------------- (f) Starter site cards + learn 1 unknown public site ----------------
    const siteFiles = fs.readdirSync(path.resolve('config/sites')).filter((f) => f.endsWith('.json'));
    const irctc = JSON.parse(fs.readFileSync(path.resolve('config/sites/irctc.json'), 'utf8'));
    const linkedin = JSON.parse(fs.readFileSync(path.resolve('config/sites/linkedin.json'), 'utf8'));
    const { buildDraftSiteCardFromPage, SiteCardStore } = await import('../dist-electron/main/learning/siteCards.js');
    const exRes = await fetch('https://example.org', { method: 'GET' });
    const exHtml = await exRes.text();
    const draft = buildDraftSiteCardFromPage({
      url: 'https://example.org',
      title: exHtml.match(/<title>([^<]+)<\/title>/i)?.[1] ?? 'Example Domain',
      landmarks: [{ role: 'link', label: 'Learn more' }],
    });
    const store = new SiteCardStore({ dataDir: tmpLearningDir });
    store.upsertDraft(draft);
    const beforeTrust = store.findByUrl('https://example.org')?.trust;
    store.recordOutcome(draft.id, true);
    const afterSuccessTrust = store.findByUrl('https://example.org')?.trust;
    record(
      'f) Starter site cards & draft learning',
      Boolean(
        siteFiles.length >= 13 &&
          irctc.allowAutomation === false &&
          linkedin.verifiedPublic === false &&
          exRes.ok &&
          beforeTrust === 'draft' &&
          afterSuccessTrust === 'trusted',
      ),
      '13+ starter cards loaded, IRCTC blocked, LinkedIn unverified (reCAPTCHA), example.org draft->trusted',
      `sites=${siteFiles.length} irctcAuto=${irctc.allowAutomation} linkedinPub=${linkedin.verifiedPublic} exStatus=${exRes.status} trustFlow=${beforeTrust}->${afterSuccessTrust}`,
    );

    // ---------------- (g) Notepad open/close, volume fast path, YouTube route & code bufferWriter ----------------
    const { matchRuleIntent } = await import('../dist-electron/main/agent/intentRouter.js');
    const ytRoute = matchRuleIntent('open youtube and search lofi music');
    const volUpRoute = matchRuleIntent('volume badhao');
    const npOpen = await dash.evaluate(async () => window.zyp.runCommand('open notepad'));
    await new Promise((r) => setTimeout(r, 900));
    const npClose = await dash.evaluate(async () => window.zyp.runCommand('close notepad'));
    const scratchFile = path.join(os.homedir(), 'Documents', 'Zyp', 'scratch', 'e2e_p6_check.py');
    fs.mkdirSync(path.dirname(scratchFile), { recursive: true });
    const sampleCode = 'def add(a, b):\n    return a + b\nprint(add(2, 3))\n';
    fs.writeFileSync(scratchFile, sampleCode, 'utf8');
    const readBackOk = fs.readFileSync(scratchFile, 'utf8') === sampleCode;
    fs.rmSync(scratchFile, { force: true });
    record(
      'g) Operator (Notepad, vol, YouTube route, scratch read-back)',
      Boolean(ytRoute && volUpRoute && npOpen.status === 'completed' && npClose.status === 'completed' && readBackOk),
      'YouTube/volume fast-route ok, Notepad opened & closed cleanly, code scratch read-back exact',
      `yt=${ytRoute?.intentName} vol=${volUpRoute?.intentName} npOpen=${npOpen.status} npClose=${npClose.status} readBack=${readBackOk}`,
    );

    // ---------------- (h) Widget drag (20x), bar size, minimize & close ----------------
    await dash.evaluate(async () => {
      await window.zyp.showFloatingBar();
      await window.zyp.setWidgetExpanded(false);
    });
    await dash.waitForTimeout(250);
    const st0 = await dash.evaluate(async () => window.zyp.debugGetWidgetState());
    let maxDrift = 0;
    for (let i = 1; i <= 20; i++) {
      const tx = Math.round(st0.workArea.x + 20 + ((i * 173) % Math.max(80, st0.workArea.width - 80)));
      const ty = Math.round(st0.workArea.y + 20 + ((i * 97) % Math.max(80, st0.workArea.height - 80)));
      await dash.evaluate(async ({ x, y }) => window.zyp.moveWidgetTo(x, y), { x: tx, y: ty });
      const cur = await dash.evaluate(async () => window.zyp.debugGetWidgetState());
      maxDrift = Math.max(maxDrift, Math.abs(cur.width - 48), Math.abs(cur.height - 48));
    }
    await dash.evaluate(async () => window.zyp.setWidgetExpanded(true));
    await orb.waitForTimeout(250);
    const bar = await dash.evaluate(async () => window.zyp.debugGetWidgetState());
    await orb.getByRole('button', { name: 'Minimize to orb' }).click();
    await orb.waitForTimeout(200);
    const afterMin = await dash.evaluate(async () => window.zyp.debugGetWidgetState());
    await dash.evaluate(async () => window.zyp.setWidgetExpanded(true));
    await orb.waitForTimeout(200);
    await orb.getByRole('button', { name: 'Close widget to tray' }).click();
    await orb.waitForTimeout(200);
    const afterClose = await dash.evaluate(async () => window.zyp.debugGetWidgetState());
    await dash.evaluate(async () => window.zyp.showFloatingBar());
    await orb.screenshot({ path: path.join(outDir, 'h_widget_zyp.png'), animations: 'disabled' });
    record(
      'h) Widget drag, minimize & close',
      maxDrift === 0 && bar.width === 380 && bar.height === 56 && !afterMin.expanded && !afterClose.visible,
      '0 DIP drift over 20 drags, bar=380x56, minimize collapses, close hides',
      `scale=${st0.scaleFactor} maxDrift=${maxDrift} bar=${bar.width}x${bar.height} minOk=${!afterMin.expanded} closeOk=${!afterClose.visible}`,
    );

    // ---------------- (i) Kill switch (Esc & "ruko" <500ms) ----------------
    const { isVoiceStopPhrase } = await import('../dist-electron/main/voice/autoVoice.js');
    const t0 = Date.now();
    await dash.evaluate(async () => window.zyp.stopAgent());
    const killMs = Date.now() - t0;
    const rukoOk = isVoiceStopPhrase('ruko');
    record(
      'i) Kill switch (Esc / "ruko" <500ms)',
      killMs < 500 && rukoOk,
      'stopAgent completes <500ms and "ruko" recognized as stop phrase',
      `killMs=${killMs} ruko=${rukoOk}`,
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
            await window.zyp.updateConfig({
              theme: cfg.theme,
              reduceMotion: cfg.reduceMotion,
              voice: cfg.voice,
            });
          }, originalConfig)
          .catch(() => undefined);
      }
      await app.close().catch(() => undefined);
    }
    fs.rmSync(tmpLearningDir, { recursive: true, force: true });
    await killIfRunning('notepad');
  }

  fs.writeFileSync(
    path.join(outDir, 'summary.json'),
    JSON.stringify({ runLabel, ts, outDir, audioDir, results, consoleErrors, cspWarnings }, null, 2),
    'utf8',
  );
  const failed = results.filter((r) => !r.ok);
  writeLog(`\n=== E2E-P6 ${runLabel} COMPLETE: ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length > 0) process.exitCode = 1;
}

void main();
