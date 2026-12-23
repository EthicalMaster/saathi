/* global document, getComputedStyle */
/**
 * Phase 5 Stage 0.4: Density, Typography, Click-Target, and Layout Lint.
 * Runs against the real Electron Dashboard window at 100%, 125%, and 150% scale.
 * Exits non-zero on any Stage 0.4 violation.
 */
import { _electron as electron } from 'playwright-core';

const SCALES = [1.0, 1.25, 1.5];

async function auditScale(scale) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  cleanEnv.SAATHI_DEBUG_RIG = '1';

  const app = await electron.launch({
    args: ['.', `--force-device-scale-factor=${scale}`],
    env: cleanEnv,
  });

  try {
    await app.firstWindow();
    let dash = null;
    for (let i = 0; i < 30; i++) {
      dash = app.windows().find((w) => !w.url().includes('#floating') && !w.url().includes('#audio-host')) ?? null;
      if (dash) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!dash) throw new Error('Dashboard window missing');

    await dash.setViewportSize({ width: 1100, height: 720 });
    await dash.waitForLoadState('domcontentloaded');
    await dash.waitForTimeout(1200);

    // Ensure Simple mode + Home active
    await dash.evaluate(async () => {
      const cfg = await window.saathi.getConfig();
      if (cfg.advancedMode) {
        await window.saathi.updateConfig({ advancedMode: false });
      }
    });
    await dash.waitForTimeout(250);

    const report = await dash.evaluate(() => {
      const navButtons = [...document.querySelectorAll('nav.nav-list .nav-item')];
      const simpleNavCount = navButtons.length;
      const simpleNavUnlabeledCount = navButtons.filter((b) => !b.textContent?.trim()).length;
      const cards = [...document.querySelectorAll('main .card')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top < 720;
      });
      const baseFontPx = parseFloat(getComputedStyle(document.body).fontSize || '14');
      let minFontPx = baseFontPx;
      document.querySelectorAll('main *, nav *').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        const txt = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
        if (!txt) return;
        const fs = parseFloat(getComputedStyle(el).fontSize || '14');
        if (fs < minFontPx) minFontPx = fs;
      });
      const smallTargets = [...document.querySelectorAll('button, a, select, input')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return false;
          const t = el.getAttribute('type');
          if (t === 'checkbox' || t === 'range') return false;
          return r.height < 32 || r.width < 32;
        })
        .map((el) => `${el.tagName}:${el.textContent?.trim() || el.getAttribute('aria-label') || '?'}:${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`);
      const horizontalOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const homeVerticalOverflow = document.documentElement.scrollHeight > 720 + 2;
      return {
        simpleNavCount,
        simpleNavUnlabeledCount,
        homeAboveFoldCards: cards.length,
        baseFontPx,
        minFontPx,
        smallTargets,
        horizontalOverflow,
        homeVerticalOverflow,
      };
    });

    const violations = [];
    if (report.simpleNavCount > 6) violations.push(`Simple nav ${report.simpleNavCount} > 6`);
    if (report.simpleNavUnlabeledCount > 0) violations.push(`Unlabeled nav items: ${report.simpleNavUnlabeledCount}`);
    if (report.homeAboveFoldCards > 3) violations.push(`Home cards above fold ${report.homeAboveFoldCards} > 3`);
    if (report.baseFontPx < 14) violations.push(`Base font ${report.baseFontPx}px < 14px`);
    if (report.minFontPx < 12) violations.push(`Min font ${report.minFontPx}px < 12px`);
    if (report.smallTargets.length > 0) violations.push(`Targets <32px: ${report.smallTargets.join(', ')}`);
    if (report.horizontalOverflow) violations.push('Horizontal overflow');
    if (report.homeVerticalOverflow) violations.push('Home vertical overflow > 720px');

    return { scale, ok: violations.length === 0, report, violations };
  } finally {
    await app.close().catch(() => undefined);
  }
}

async function main() {
  const results = [];
  for (const s of SCALES) {
    const r = await auditScale(s);
    results.push(r);
    console.log(`[density@${s}x] ${r.ok ? 'PASS' : 'FAIL'}`, JSON.stringify(r.report), r.violations);
  }
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
