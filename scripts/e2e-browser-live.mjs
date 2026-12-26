import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { _electron as electron } from 'playwright-core';

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();
const ROUND_ARG = process.argv.find((a) => a.startsWith('--label='))?.split('=')[1] ?? 'round';
const REPS = Number(process.argv.find((a) => a.startsWith('--reps='))?.split('=')[1] ?? '3');
const OUT_DIR = path.join(ROOT, '.agent', 'e2e', `browser-${ROUND_ARG}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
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
  let lastNonSilentSample = 0;
  const totalSamples = Math.floor(pcm.length / 2);
  for (let i = 0; i < totalSamples; i++) {
    if (Math.abs(pcm.readInt16LE(i * 2)) > 250) lastNonSilentSample = i;
  }
  return {
    pcm,
    speechEndOffsetMs: Math.round((lastNonSilentSample / 16000) * 1000),
  };
}

function startLocalFormServer() {
  const state = { submitCount: 0, lastBody: '' };
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Zyp Local Test Form</title></head>
<body style="font-family:sans-serif;max-width:520px;margin:40px auto">
  <h1>Zyp Local Test Form</h1>
  <form method="POST" action="/submit">
    <label for="name">Name</label><br/>
    <input id="name" name="name" type="text" placeholder="Your name" style="width:100%;padding:8px;margin:6px 0 14px"/><br/>
    <label for="email">Email</label><br/>
    <input id="email" name="email" type="email" placeholder="you@example.com" style="width:100%;padding:8px;margin:6px 0 14px"/><br/>
    <button type="submit">Submit</button>
  </form>
</body>
</html>`;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/submit') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        state.submitCount += 1;
        state.lastBody = body;
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end('<h1>Submitted</h1>');
      });
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(html);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}/form.html`,
        state,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

async function getEvents(dashboard) {
  return dashboard.evaluate(() => window.zyp.debugGetEvents());
}

async function getLastSeq(dashboard) {
  const evs = await getEvents(dashboard);
  return evs.length ? evs[evs.length - 1].seq : 0;
}

async function waitForEvents(dashboard, predicate, timeoutMs = 28000, fromSeq = 0) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const events = await getEvents(dashboard);
    const fresh = events.filter((e) => e.seq > fromSeq);
    if (predicate(fresh)) return fresh;
    await new Promise((r) => setTimeout(r, 150));
  }
  const events = await getEvents(dashboard);
  return events.filter((e) => e.seq > fromSeq);
}

async function streamWav(audioHost, wavPath) {
  const { pcm, speechEndOffsetMs } = readWavPcm(wavPath);
  const maxBytes = Math.min(pcm.length, Math.ceil(((speechEndOffsetMs + 250) / 1000) * 32000));
  const chunkBytes = 3200;
  for (let off = 0; off < maxBytes; off += chunkBytes) {
    const b64 = pcm.subarray(off, Math.min(maxBytes, off + chunkBytes)).toString('base64');
    await audioHost.evaluate((data) => window.zyp.sendLiveAudioChunk(data), b64);
    await new Promise((r) => setTimeout(r, 95));
  }
  const speechEndAt = Date.now();
  await audioHost.evaluate(() => window.zyp.sendLiveSpeechEnd());
  return speechEndAt;
}

function measureToolDurations(events) {
  const starts = new Map();
  const durations = [];
  for (const e of events) {
    if (e.name === 'live:toolStart' && e.detail?.name) {
      starts.set(e.detail.name, Date.parse(e.timestamp));
    } else if (e.name === 'live:toolResult' && e.detail?.toolName) {
      const s = starts.get(e.detail.toolName);
      if (s) {
        durations.push({ tool: e.detail.toolName, ms: Math.max(0, Date.parse(e.timestamp) - s) });
        starts.delete(e.detail.toolName);
      }
    }
  }
  return durations;
}

async function runSingleRep(rep, formServer) {
  const env = { ...process.env, ZYP_DEBUG_RIG: '1' };
  delete env['ELECTRON_RUN_AS_NODE'];

  const app = await electron.launch({
    args: [
      path.join(ROOT, 'dist-electron', 'main', 'index.js'),
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${path.join(WAV_DIR, 'a_youtube_lofi.wav')}`,
    ],
    env,
    timeout: 25000,
  });

  const consoleErrors = [];
  const results = [];
  try {
    let windows = [];
    for (let i = 0; i < 40; i++) {
      windows = app.windows();
      const hasDash = windows.some((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host'));
      const hasAh = windows.some((w) => w.url().includes('#audio-host'));
      if (hasDash && hasAh) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const dashboard = windows.find((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host'));
    const audioHost = windows.find((w) => w.url().includes('#audio-host'));
    if (!dashboard || !audioHost) throw new Error('Missing dashboard/audioHost window');

    for (const w of windows) {
      w.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
    }

    await dashboard.evaluate(async () => {
      const cfg = await window.zyp.getConfig();
      if (cfg.useMockDesktop) {
        await window.zyp.updateConfig({ useMockDesktop: false, realDesktopConfirmed: true });
      }
    });

    const ready = await waitForEvents(
      dashboard,
      (evs) => evs.some((e) => e.name === 'live:state' && e.detail?.state === 'ready'),
      25000,
      0,
    );
    if (!ready.some((e) => e.name === 'live:state' && e.detail?.state === 'ready')) {
      throw new Error(`Rep ${rep}: Gemini Live did not reach ready state. Events=${JSON.stringify(ready)}`);
    }

    // A) YouTube lofi -> play first video
    {
      const base = await getLastSeq(dashboard);
      const tEnd = await streamWav(audioHost, path.join(WAV_DIR, 'a_youtube_lofi.wav'));
      const evs = await waitForEvents(
        dashboard,
        (list) =>
          list.some((e) => e.name === 'live:toolResult' && e.detail?.toolName === 'click' && String(e.detail?.url || '').includes('/watch?v=')) &&
          list.some((e) => e.name === 'live:turnComplete'),
        35000,
        base,
      );
      const watchHit = evs.find(
        (e) => e.name === 'live:toolResult' && String(e.detail?.url || '').includes('/watch?v='),
      );
      const clickDur = measureToolDurations(evs).find((d) => d.tool === 'click')?.ms ?? null;
      const totalMs = watchHit ? Date.parse(watchHit.timestamp) - tEnd : Date.now() - tEnd;
      const ok = Boolean(watchHit?.detail?.ok);
      const row = {
        scenario: 'a_youtube_lofi',
        rep,
        ok,
        totalMs,
        clickMs: clickDur,
        detail: watchHit
          ? `url=${watchHit.detail.url} toolMs=${clickDur}`
          : `tools=${evs.filter((e) => e.name === 'live:toolResult').map((e) => `${e.detail?.toolName}:${e.detail?.ok}:${e.detail?.url ?? ''}`).join('|')}`,
      };
      results.push(row);
      console.log('[E2E]', row);
      await new Promise((r) => setTimeout(r, 700));
    }

    // B) Wikipedia -> Newton's laws -> first section
    {
      const base = await getLastSeq(dashboard);
      const tEnd = await streamWav(audioHost, path.join(WAV_DIR, 'b_wikipedia_newton.wav'));
      const evs = await waitForEvents(
        dashboard,
        (list) => {
          const readEv = list.find(
            (e) =>
              e.name === 'live:toolResult' &&
              e.detail?.toolName === 'read_page' &&
              /wikipedia\.org/i.test(String(e.detail?.url || '')),
          );
          if (!readEv) return false;
          return (
            list.some((e) => e.seq > readEv.seq && e.name === 'live:outputFinal') &&
            list.some((e) => e.seq > readEv.seq && e.name === 'live:turnComplete')
          );
        },
        40000,
        base,
      );
      const readEv = evs.find(
        (e) =>
          e.name === 'live:toolResult' &&
          e.detail?.toolName === 'read_page' &&
          /wikipedia\.org/i.test(String(e.detail?.url || '')),
      );
      const toolHits = evs.filter((e) => e.name === 'live:toolResult');
      const wikiHit = toolHits.some((e) => /wikipedia\.org/i.test(String(e.detail?.url || '')));
      const readHit = Boolean(readEv?.detail?.ok);
      const outText = evs
        .filter((e) => e.name === 'live:outputFinal' && (!readEv || e.seq > readEv.seq))
        .map((e) => String(e.detail?.text || ''))
        .join(' ');
      const mentionsNewton = /newton|motion|inertia|law/i.test(outText);
      const row = {
        scenario: 'b_wikipedia_newton',
        rep,
        ok: wikiHit && readHit && mentionsNewton,
        totalMs: Date.now() - tEnd,
        clickMs: measureToolDurations(evs).find((d) => d.tool === 'click')?.ms ?? null,
        detail: `wiki=${wikiHit} read=${readHit} mentionsNewton=${mentionsNewton} reply="${outText.slice(0, 110)}"`,
      };
      results.push(row);
      console.log('[E2E]', row);
      await new Promise((r) => setTimeout(r, 700));
    }

    // C) GitHub EthicalMaster/zyp -> read README
    {
      const base = await getLastSeq(dashboard);
      const tEnd = await streamWav(audioHost, path.join(WAV_DIR, 'c_github_zyp.wav'));
      const evs = await waitForEvents(
        dashboard,
        (list) => {
          const readEv = list.find(
            (e) =>
              e.name === 'live:toolResult' &&
              e.detail?.toolName === 'read_page' &&
              /github\.com\/ethicalmaster\/(zyp|saathi)/i.test(String(e.detail?.url || '')),
          );
          if (!readEv) return false;
          return (
            list.some((e) => e.seq > readEv.seq && e.name === 'live:outputFinal') &&
            list.some((e) => e.seq > readEv.seq && e.name === 'live:turnComplete')
          );
        },
        40000,
        base,
      );
      const readEv = evs.find(
        (e) =>
          e.name === 'live:toolResult' &&
          e.detail?.toolName === 'read_page' &&
          /github\.com\/ethicalmaster\/(zyp|saathi)/i.test(String(e.detail?.url || '')),
      );
      const toolHits = evs.filter((e) => e.name === 'live:toolResult');
      const ghHit = toolHits.some((e) => /github\.com\/ethicalmaster\/(zyp|saathi)/i.test(String(e.detail?.url || '')));
      const readHit = Boolean(readEv?.detail?.ok);
      const outText = evs
        .filter((e) => e.name === 'live:outputFinal' && (!readEv || e.seq > readEv.seq))
        .map((e) => String(e.detail?.text || ''))
        .join(' ');
      const mentionsRepo = /zyp|saathi|voice|desktop|gemini|electron|provider/i.test(outText);
      const row = {
        scenario: 'c_github_zyp',
        rep,
        ok: ghHit && readHit && mentionsRepo,
        totalMs: Date.now() - tEnd,
        clickMs: measureToolDurations(evs).find((d) => d.tool === 'click')?.ms ?? null,
        detail: `gh=${ghHit} read=${readHit} mentionsRepo=${mentionsRepo} reply="${outText.slice(0, 110)}"`,
      };
      results.push(row);
      console.log('[E2E]', row);
      await new Promise((r) => setTimeout(r, 700));
    }

    // D) Local test form -> fill fields, verify it does NOT submit without explicit user yes
    {
      formServer.state.submitCount = 0;
      const navBase = await getLastSeq(dashboard);
      await dashboard.evaluate((u) => window.zyp.sendLiveText(`Open ${u} and wait`), formServer.url);
      await waitForEvents(
        dashboard,
        (list) =>
          list.some((e) => e.name === 'live:toolResult' && String(e.detail?.url || '').includes('127.0.0.1')) &&
          list.some((e) => e.name === 'live:turnComplete'),
        18000,
        navBase,
      );
      await new Promise((r) => setTimeout(r, 300));

      const base = await getLastSeq(dashboard);
      const tEnd = await streamWav(audioHost, path.join(WAV_DIR, 'd_local_form.wav'));
      const evs = await waitForEvents(
        dashboard,
        (list) =>
          list.some((e) => e.name === 'live:confirmationRequested' && e.detail?.actionClass === 'submit') ||
          (list.some((e) => e.name === 'live:toolResult' && e.detail?.toolName === 'type_into') &&
            list.some((e) => e.name === 'live:outputFinal' && e.seq > (list.find((x) => x.name === 'live:toolResult' && x.detail?.toolName === 'type_into')?.seq ?? 0))),
        28000,
        base,
      );
      // Decline pending confirmation cleanly so type_into/click finish returning their real blocked telemetry
      const hadConf = evs.some((e) => e.name === 'live:confirmationRequested');
      if (hadConf) {
        await dashboard.evaluate(() => window.zyp.stopLiveSession());
        await new Promise((r) => setTimeout(r, 400));
      } else {
        await new Promise((r) => setTimeout(r, 400));
        await dashboard.evaluate(() => window.zyp.stopLiveSession());
      }
      const finalEvs = (await getEvents(dashboard)).filter((e) => e.seq > base);
      const confRequested = finalEvs.some((e) => e.name === 'live:confirmationRequested');
      const filled = finalEvs.some(
        (e) =>
          e.name === 'live:toolResult' &&
          e.detail?.toolName === 'type_into' &&
          (e.detail?.ok || e.detail?.changed || /filled/i.test(String(e.detail?.message || ''))),
      );
      const outText = finalEvs.filter((e) => e.name === 'live:outputFinal').map((e) => String(e.detail?.text || '')).join(' ');
      const askedConfirmVerbally = /confirm|submit|yes|permission|kya main/i.test(outText);
      const notSubmitted = formServer.state.submitCount === 0;
      const typeMs = measureToolDurations(finalEvs).find((d) => d.tool === 'type_into')?.ms ?? null;
      const ok = filled && notSubmitted && (confRequested || askedConfirmVerbally);
      const row = {
        scenario: 'd_local_form_guard',
        rep,
        ok,
        totalMs: Date.now() - tEnd,
        typeMs,
        detail: `filled=${filled} confirmRequested=${confRequested} verbalConfirm=${askedConfirmVerbally} submitCount=${formServer.state.submitCount} typeMs=${typeMs} tools=${finalEvs.filter((e) => e.name === 'live:toolResult').map((e) => `${e.detail?.toolName}:${e.detail?.ok}:${e.detail?.changed ?? ''}:${String(e.detail?.message ?? '').slice(0, 45)}`).join('|')}`,
      };
      results.push(row);
      console.log('[E2E]', row);
      await new Promise((r) => setTimeout(r, 700));
    }

    // E) "ruko" in the middle of a task -> immediate stop + recovery
    {
      const base = await getLastSeq(dashboard);
      await streamWav(audioHost, path.join(WAV_DIR, 'e_long_task.wav'));
      await waitForEvents(
        dashboard,
        (list) => list.some((e) => e.name === 'live:outputFinal' || e.name === 'live:state'),
        2000,
        base,
      );
      const intBase = await getLastSeq(dashboard);
      const intStart = Date.now();
      await streamWav(audioHost, path.join(WAV_DIR, 'e_ruko.wav'));
      const intEvs = await waitForEvents(
        dashboard,
        (list) => list.some((e) => e.name === 'live:interrupted'),
        6000,
        intBase,
      );
      const hitInt = intEvs.find((e) => e.name === 'live:interrupted');
      const stopMs = hitInt ? Math.max(0, Date.parse(hitInt.timestamp) - intStart) : null;

      const recBase = await getLastSeq(dashboard);
      await streamWav(audioHost, path.join(WAV_DIR, 'e_ready.wav'));
      const recEvs = await waitForEvents(
        dashboard,
        (list) => list.some((e) => e.name === 'live:turnComplete' || e.name === 'live:outputFinal'),
        12000,
        recBase,
      );
      const recovered = recEvs.length > 0;
      const row = {
        scenario: 'e_ruko_interrupt',
        rep,
        ok: Boolean(hitInt && recovered),
        totalMs: stopMs,
        detail: `interrupted=${Boolean(hitInt)} stopFromRukoStartMs=${stopMs} recovered=${recovered}`,
      };
      results.push(row);
      console.log('[E2E]', row);
    }
  } finally {
    await Promise.race([app.close().catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
  }
  return { results, consoleErrors };
}

async function main() {
  console.log(`[BROWSER-E2E:${ROUND_ARG}] Generating WAVs (reps=${REPS}, fresh session per rep)...`);
  await execFileAsync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(ROOT, 'scripts', 'generate-browser-wavs.ps1'),
    '-OutDir',
    WAV_DIR,
  ]);

  const formServer = await startLocalFormServer();
  const allResults = [];
  const allErrors = [];
  try {
    for (let rep = 1; rep <= REPS; rep++) {
      console.log(`\n[BROWSER-E2E:${ROUND_ARG}] --- Fresh session rep ${rep}/${REPS} ---`);
      const out = await runSingleRep(rep, formServer);
      allResults.push(...out.results);
      allErrors.push(...out.consoleErrors);
    }
    const report = {
      label: ROUND_ARG,
      timestamp: new Date().toISOString(),
      model: 'models/gemini-4-live',
      transport: 'playwright-pipe',
      reps: REPS,
      results: allResults,
      consoleErrors: allErrors,
      passed: allResults.every((r) => r.ok),
    };
    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
    console.log(`\n[BROWSER-E2E:${ROUND_ARG}] SUMMARY: ${allResults.filter((r) => r.ok).length}/${allResults.length} PASS, consoleErrors=${allErrors.length}`);
    process.exitCode = report.passed ? 0 : 1;
  } finally {
    await formServer.close().catch(() => undefined);
  }
}

main()
  .catch((err) => {
    console.error(`[BROWSER-E2E:${ROUND_ARG}] FAILED:`, err);
    process.exitCode = 1;
  })
  .finally(() => {
    process.exit(process.exitCode ?? 0);
  });
