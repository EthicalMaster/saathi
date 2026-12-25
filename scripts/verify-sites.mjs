/* global AbortController, clearTimeout */
/**
 * Read-only public page check for starter site cards (`config/sites/*.json`).
 * Never logs in, never submits data, never bypasses blocks or CAPTCHAs.
 * Marks public reachability (`verifiedPublic`) and HTTP status honestly; login-gated internals remain unverified.
 */
import fs from 'node:fs';
import path from 'node:path';

const SITE_DIR = path.resolve('config/sites');

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
  return m?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
}

async function main() {
  const files = fs.readdirSync(SITE_DIR).filter((f) => f.endsWith('.json')).sort();
  const checkedAt = new Date().toISOString();
  console.log(`=== Verifying ${files.length} starter site cards (read-only public HEAD/GET) ===`);

  for (const f of files) {
    const full = path.join(SITE_DIR, f);
    const card = JSON.parse(fs.readFileSync(full, 'utf8'));
    const domain = card.domains[0];
    const startPath = card.keyPages?.[0]?.path ?? '/';
    const url = startPath.startsWith('http') ? startPath : `https://${domain}${startPath}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const text = await res.text().catch(() => '');
      const title = extractTitle(text);
      const visibleText = text.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
      const blockedOrCaptcha = /verify you are human|just a moment\.\.\.|robot check|please solve the captcha|recaptcha|checking your browser/i.test(
        `${title}\n${visibleText}`,
      );
      const ok = res.ok && !blockedOrCaptcha;
      card.verifiedPublic = ok;
      card.verifiedAt = checkedAt;
      card.lastCheckStatus = blockedOrCaptcha
        ? `HTTP ${res.status} (gated by bot/CAPTCHA check — not bypassed)`
        : `HTTP ${res.status}${title ? ` — ${title.slice(0, 50)}` : ''}`;
      console.log(`  [${card.id}] ${card.lastCheckStatus} (requiresLogin=${card.requiresLogin})`);
    } catch (err) {
      card.verifiedPublic = false;
      card.verifiedAt = checkedAt;
      card.lastCheckStatus = `unreachable (${err instanceof Error ? err.name : 'network'})`;
      console.log(`  [${card.id}] ${card.lastCheckStatus}`);
    }
    fs.writeFileSync(full, JSON.stringify(card, null, 2) + '\n', 'utf8');
  }
}

main().catch((err) => {
  console.error('verify-sites failed:', err);
  process.exit(1);
});
