/* global document */
/**
 * Phase 5 Stage 4.8: Visual Design Review Loop screenshot harness.
 * Captures the 5 Simple pages + collapsed/expanded floating widget across
 * Aurora, Paper, and Midnight themes at 100% and 150% scale into `media/design-review/phase5/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';

async function captureScale(round, scale) {
  const outDir = path.resolve('media/design-review/phase5', round, `scale_${scale}`);
  fs.mkdirSync(outDir, { recursive: true });
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  cleanEnv.SAATHI_DEBUG_RIG = '1';

  const consoleErrors = [];
  const app = await electron.launch({
    args: ['.', `--force-device-scale-factor=${scale}`],
    env: cleanEnv,
  });

  try {
    await app.firstWindow();
    let dash = null;
    let orb = null;
    for (let i = 0; i < 30; i++) {
      const wins = app.windows();
      dash = wins.find((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host')) ?? null;
      orb = wins.find((w) => w.url().includes('#floating')) ?? null;
      if (dash && orb) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!dash) throw new Error('Dashboard missing');
    dash.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    await dash.setViewportSize({ width: 1100, height: 720 });
    await dash.waitForLoadState('domcontentloaded');
    await dash.waitForTimeout(1400);

    const orig = await dash.evaluate(async () => window.saathi.getConfig());
    const themes = scale === 1 ? ['aurora', 'paper', 'midnight'] : ['aurora'];
    const tabs = ['Home', 'Activity', 'Voice', 'Connections', 'Settings'];

    for (const theme of themes) {
      await dash.evaluate(async (t) => window.saathi.updateConfig({ theme: t }), theme);
      await dash.waitForTimeout(260);
      for (const tab of tabs) {
        await dash.getByRole('button', { name: tab, exact: true }).click();
        await dash.waitForTimeout(240);
        if (tab === 'Connections') {
          await dash.evaluate(() => {
            document.querySelectorAll('input[placeholder*="Configured ("]').forEach((el) => {
              el.setAttribute('placeholder', 'Configured (••••)');
            });
          });
        }
        await dash.screenshot({
          path: path.join(outDir, `${theme}_${tab.toLowerCase()}.png`),
          animations: 'disabled',
        });
      }
    }

    if (orb && scale === 1) {
      await dash.evaluate(async () => window.saathi.showFloatingBar());
      await orb.waitForTimeout(350);
      await orb.screenshot({ path: path.join(outDir, 'orb_collapsed.png'), animations: 'disabled' }).catch(() => undefined);
      await dash.evaluate(async () => window.saathi.setWidgetExpanded(true));
      await orb.waitForTimeout(350);
      await orb.screenshot({ path: path.join(outDir, 'orb_expanded.png'), animations: 'disabled' }).catch(() => undefined);
      await dash.evaluate(async () => {
        await window.saathi.setWidgetExpanded(false);
        await window.saathi.hideFloatingBar();
      });
    }

    await dash.evaluate(async (t) => window.saathi.updateConfig({ theme: t }), orig.theme);
    return { scale, consoleErrors };
  } finally {
    await app.close().catch(() => undefined);
  }
}

async function main() {
  const round = process.argv[2] ?? 'round1';
  const r1 = await captureScale(round, 1);
  const r15 = await captureScale(round, 1.5);
  console.log(JSON.stringify({ round, results: [r1, r15] }, null, 2));
  if (r1.consoleErrors.length + r15.consoleErrors.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
