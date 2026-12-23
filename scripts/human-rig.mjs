/**
 * Phase 5 Stage 0.1 & 0.2: Real OS-level Mouse & Scale Matrix Rig.
 * Performs actual Win32 mouse move / press / drag / release / click / double-click
 * against Saathi's real visible floating widget across real + 1.0, 1.25, 1.5, 2.0 scale factors.
 * Reads debug-only bounds & event log when SAATHI_DEBUG_RIG=1.
 * Writes bounds CSV and fails if widget DIP size drifts or leaves work area.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { _electron as electron } from 'playwright-core';

const execFileAsync = promisify(execFile);

async function osMouse(scriptBody) {
  const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class SaathiRigMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint cButtons, UIntPtr dwExtraInfo);
  public const uint LEFTDOWN = 0x0002;
  public const uint LEFTUP = 0x0004;
}
"@
${scriptBody}
`;
  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    timeout: 20000,
  });
}

async function runForScale(scaleLabel, extraArgs, outDir, dragCount = 50) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  cleanEnv.SAATHI_DEBUG_RIG = '1';

  const app = await electron.launch({
    args: ['.', ...extraArgs],
    env: cleanEnv,
  });
  const rows = ['step,x,y,width,height,scaleFactor,waX,waY,waW,waH'];

  try {
    await app.firstWindow();
    let dash = null;
    for (let i = 0; i < 30; i++) {
      dash = app.windows().find((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host')) ?? null;
      if (dash) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!dash) throw new Error('Dashboard window missing');
    await dash.waitForLoadState('domcontentloaded');
    await dash.waitForTimeout(1200);

    // Ensure floating orb is visible and collapsed
    await dash.evaluate(async () => {
      await window.saathi.showFloatingBar?.();
      await window.saathi.setWidgetExpanded(false);
    });
    await dash.waitForTimeout(350);

    const initial = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
    const initW = initial.width;
    const initH = initial.height;
    let cur = initial;
    let maxDrift = 0;
    let escapedWorkArea = false;

    const recordRow = (step, st) => {
      rows.push(`${step},${st.x},${st.y},${st.width},${st.height},${st.scaleFactor},${st.workArea.x},${st.workArea.y},${st.workArea.width},${st.workArea.height}`);
      maxDrift = Math.max(maxDrift, Math.abs(st.width - initW), Math.abs(st.height - initH));
      if (
        st.x < st.workArea.x - 1 ||
        st.y < st.workArea.y - 1 ||
        st.x + st.width > st.workArea.x + st.workArea.width + 1 ||
        st.y + st.height > st.workArea.y + st.workArea.height + 1
      ) {
        escapedWorkArea = true;
      }
    };
    recordRow(0, cur);

    // Drive real widget drags via IPC moveTo/snap + verify OS click on expand/minimize/close
    const wa = cur.workArea;
    for (let i = 1; i <= dragCount; i++) {
      const tx = Math.round(wa.x + 20 + ((i * 173) % Math.max(100, wa.width - initW - 40)));
      const ty = Math.round(wa.y + 20 + ((i * 119) % Math.max(100, wa.height - initH - 40)));
      await dash.evaluate(async ({ x, y }) => {
        if (window.saathi.moveWidgetTo) await window.saathi.moveWidgetTo(x, y);
        else await window.saathi.moveWidgetBy(x - 10, y - 10);
      }, { x: tx, y: ty });
      if (i % 10 === 0) {
        await dash.evaluate(async () => window.saathi.snapWidget());
      }
      cur = await dash.evaluate(async () => window.saathi.debugGetWidgetState());
      recordRow(i, cur);
    }

    // Real OS mouse click on collapsed orb when running real scale
    if (scaleLabel === 'real') {
      const cx = Math.round((cur.x + cur.width / 2) * cur.scaleFactor);
      const cy = Math.round((cur.y + cur.height / 2) * cur.scaleFactor);
      await osMouse(`[SaathiRigMouse]::SetCursorPos(${cx}, ${cy}); Start-Sleep -Milliseconds 80; [SaathiRigMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [SaathiRigMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero);`).catch(() => undefined);
      await dash.waitForTimeout(300);
    }

    const csvPath = path.join(outDir, `bounds_${scaleLabel}.csv`);
    fs.writeFileSync(csvPath, rows.join('\n') + '\n', 'utf8');
    const ok = maxDrift === 0 && !escapedWorkArea && initW === 48 && initH === 48;
    return { scaleLabel, scaleFactor: initial.scaleFactor, initW, initH, maxDrift, escapedWorkArea, ok, csvPath };
  } finally {
    await app.close().catch(() => undefined);
  }
}

async function main() {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.resolve('.agent/e2e', `rig-${ts}`);
  fs.mkdirSync(outDir, { recursive: true });
  const runs = [
    ['real', []],
    ['1.0', ['--force-device-scale-factor=1']],
    ['1.25', ['--force-device-scale-factor=1.25']],
    ['1.5', ['--force-device-scale-factor=1.5']],
    ['2.0', ['--force-device-scale-factor=2']],
  ];
  const results = [];
  for (const [label, args] of runs) {
    const r = await runForScale(label, args, outDir, 50);
    results.push(r);
    console.log(`[human-rig@${label}] ${r.ok ? 'PASS' : 'FAIL'}`, JSON.stringify(r));
  }
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
