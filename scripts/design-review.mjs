/* global document */
/**
 * Phase 4 Stage 7.4: Design Review Loop screenshot harness.
 * Captures Dashboard key pages & Floating Orb across Aurora, Paper, and Midnight themes
 * into `media/design-review/`, and runs lightweight automated checks (target sizes,
 * zero console errors, zero horizontal overflow).
 */
import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';

async function main() {
  const round = process.argv[2] ?? 'round1';
  const outDir = path.resolve('media/design-review', round);
  fs.mkdirSync(outDir, { recursive: true });

  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const consoleErrors = [];
  const findings = [];
  const app = await electron.launch({ args: ['.'], env: cleanEnv });

  try {
    await app.firstWindow();
    let dash = null;
    let orb = null;
    for (let i = 0; i < 30; i++) {
      const wins = app.windows();
      dash = wins.find((w) => !w.url().includes('#floating')) ?? null;
      orb = wins.find((w) => w.url().includes('#floating')) ?? null;
      if (dash && orb) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!dash) throw new Error('Dashboard window did not open');

    dash.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    await dash.waitForLoadState('domcontentloaded');
    await dash.waitForTimeout(1800);

    const originalCfg = await dash.evaluate(async () => window.saathi.getConfig());
    const themes = ['aurora', 'paper', 'midnight'];
    const tabs = ['Home', 'Connections', 'Voice', 'Memory', 'Quota', 'Research', 'Logs', 'Settings'];

    for (const theme of themes) {
      await dash.evaluate(async (t) => window.saathi.updateConfig({ theme: t }), theme);
      await dash.waitForTimeout(300);

      for (const tab of tabs) {
        await dash.getByRole('button', { name: tab, exact: true }).click();
        await dash.waitForTimeout(300);
        // Never leak even partial masked key prefixes into committed design-review screenshots
        if (tab === 'Connections') {
          await dash.evaluate(() => {
            document.querySelectorAll('.badge').forEach((el) => {
              if (el.textContent?.includes('Configured (')) {
                el.textContent = 'Configured (••••)';
              }
            });
          });
        }
        await dash.screenshot({
          path: path.join(outDir, `${theme}_${tab.toLowerCase()}.png`),
          animations: 'disabled',
        });

        const audit = await dash.evaluate(() => {
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
          const smallBtns = [...document.querySelectorAll('button.btn-primary, button.btn-secondary, button.btn-danger')]
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && r.height < 38;
            })
            .map((b) => `${b.textContent?.trim() || b.getAttribute('aria-label')}:${Math.round(b.getBoundingClientRect().height)}px`);
          return { overflow, smallBtns };
        });
        if (audit.overflow) findings.push(`[${theme}/${tab}] Horizontal overflow detected`);
        if (audit.smallBtns.length > 0) {
          findings.push(`[${theme}/${tab}] Sub-40px targets: ${audit.smallBtns.join(', ')}`);
        }
      }
    }

    if (orb) {
      await dash.evaluate(async () => window.saathi.toggleFloatingBar());
      await orb.waitForLoadState('domcontentloaded');
      await orb.waitForTimeout(500);
      await orb.screenshot({ path: path.join(outDir, 'orb_collapsed.png'), animations: 'disabled', timeout: 15000 }).catch(() => undefined);
      await dash.evaluate(async () => window.saathi.setWidgetExpanded(true));
      await orb.waitForTimeout(500);
      await orb.screenshot({ path: path.join(outDir, 'orb_expanded.png'), animations: 'disabled', timeout: 15000 }).catch(() => undefined);
      await dash.evaluate(async () => {
        await window.saathi.setWidgetExpanded(false);
        await window.saathi.hideFloatingBar();
      });
    }

    // Restore original config cleanly
    await dash.evaluate(async (cfg) => window.saathi.updateConfig({ theme: cfg.theme }), originalCfg);

    const summary = { round, consoleErrors, findings, capturedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(outDir, 'audit.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await app.close().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
