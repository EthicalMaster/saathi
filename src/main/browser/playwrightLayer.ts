import path from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';

export interface BrowserInteractiveElement {
  index: number;
  tag: string;
  role: string;
  label: string;
  type?: string;
  href?: string;
  isPassword: boolean;
  isSensitive: boolean;
  disabled: boolean;
}

export interface BrowserPageSnapshot {
  url: string;
  title: string;
  language: string;
  text: string;
  headings: string[];
  links: Array<{ text: string; href: string }>;
  formFields: Array<{ id: string; name: string; label: string; type: string }>;
}

/**
 * Shared Playwright browser layer (Phase C1) using a dedicated persistent Zyp profile
 * inside app userData. Defaults to Microsoft Edge (`msedge`), falling back to Chrome/Chromium.
 */
export class ZypBrowserLayer {
  private cdpBrowser: Browser | null = null;
  private isCdpAttached = false;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private readonly translationCache = new Map<string, string>();

  constructor(private readonly userDataDir: string) {}

  getProfileDir(): string {
    return path.join(this.userDataDir, 'zyp-browser-profile');
  }

  isConnected(): boolean {
    return Boolean(this.context && this.page && !this.page.isClosed());
  }

  getConnectionMode(): 'cdp' | 'profile' | 'disconnected' {
    if (!this.context) return 'disconnected';
    return this.isCdpAttached ? 'cdp' : 'profile';
  }

  /**
   * Optionally attach to an already-open Chrome/Edge launched with `--remote-debugging-port=9222`.
   * Only connects to loopback endpoints (`127.0.0.1` / `localhost`) for safety.
   * Never kills the user's browser on disconnect.
   */
  async connectCdp(
    cdpUrl = 'http://127.0.0.1:9222',
  ): Promise<{ ok: boolean; mode: 'cdp'; tabs: number; message: string }> {
    let parsed: URL;
    try {
      parsed = new URL(cdpUrl);
    } catch {
      return { ok: false, mode: 'cdp', tabs: 0, message: `Invalid CDP URL: ${cdpUrl}` };
    }
    if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
      return {
        ok: false,
        mode: 'cdp',
        tabs: 0,
        message: 'CDP attach only allows localhost / 127.0.0.1 endpoints.',
      };
    }
    try {
      const { chromium } = await import('playwright-core');
      const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 2500 });
      const ctx = browser.contexts()[0];
      if (!ctx) {
        await browser.close().catch(() => undefined);
        return { ok: false, mode: 'cdp', tabs: 0, message: 'No browser context exposed over CDP.' };
      }
      this.cdpBrowser = browser;
      this.isCdpAttached = true;
      this.context = ctx;
      const pages = ctx.pages().filter((p) => !p.isClosed());
      this.page = pages[pages.length - 1] ?? (await ctx.newPage());
      return {
        ok: true,
        mode: 'cdp',
        tabs: pages.length,
        message: `Attached to open browser via CDP (${pages.length} tab(s)).`,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'cdp',
        tabs: 0,
        message: `CDP attach unavailable on ${cdpUrl}: ${err instanceof Error ? err.message.slice(0, 120) : String(err)}`,
      };
    }
  }

  async openOrAttach(
    mode: 'cdp_or_profile' | 'cdp' | 'profile' = 'cdp_or_profile',
    cdpUrl = 'http://127.0.0.1:9222',
  ): Promise<{ ok: boolean; mode: 'cdp' | 'profile'; message: string }> {
    if (this.isConnected()) {
      return {
        ok: true,
        mode: this.isCdpAttached ? 'cdp' : 'profile',
        message: `Already connected (${this.isCdpAttached ? 'CDP' : 'Zyp profile'}).`,
      };
    }
    if (mode === 'cdp' || mode === 'cdp_or_profile') {
      const attached = await this.connectCdp(cdpUrl);
      if (attached.ok) {
        return { ok: true, mode: 'cdp', message: attached.message };
      }
      if (mode === 'cdp') {
        return {
          ok: false,
          mode: 'cdp',
          message: `${attached.message} Launch Chrome/Edge with --remote-debugging-port=9222 to attach directly, or use Zyp profile.`,
        };
      }
    }
    const launched = await this.open('msedge');
    return { ok: launched.ok, mode: 'profile', message: `Opened Zyp browser (${launched.channel}).` };
  }

  async open(preferredChannel: 'msedge' | 'chrome' = 'msedge'): Promise<{ ok: boolean; channel: string }> {
    if (this.context && this.page && !this.page.isClosed()) {
      return { ok: true, channel: 'existing' };
    }
    const { chromium } = await import('playwright-core');
    const channels: Array<'msedge' | 'chrome' | undefined> =
      preferredChannel === 'msedge' ? ['msedge', 'chrome', undefined] : ['chrome', 'msedge', undefined];

    let lastErr: unknown;
    for (const channel of channels) {
      try {
        this.context = await chromium.launchPersistentContext(this.getProfileDir(), {
          headless: false,
          ...(channel ? { channel } : {}),
          viewport: { width: 1280, height: 800 },
        });
        this.page = this.context.pages()[0] ?? (await this.context.newPage());
        return { ok: true, channel: channel ?? 'chromium' };
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(
      `Failed to launch Zyp browser profile: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
    );
  }

  private requirePage(): Page {
    if (!this.page || this.page.isClosed()) {
      throw new Error('Zyp browser is not open. Call open() first.');
    }
    return this.page;
  }

  async goto(url: string): Promise<{ url: string; title: string }> {
    const p = this.requirePage();
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    return { url: p.url(), title: await p.title() };
  }

  async readPage(opts: { maxChars?: number; mainOnly?: boolean } = {}): Promise<BrowserPageSnapshot> {
    const p = this.requirePage();
    const maxChars = opts.maxChars ?? 6000;
    const raw = await p.evaluate<
      {
        language: string;
        text: string;
        headings: string[];
        links: Array<{ text: string; href: string }>;
        formFields: Array<{ id: string; name: string; label: string; type: string }>;
      },
      boolean
    >(
      `((mainOnly) => {
        const root = (mainOnly && document.querySelector('main, article, [role="main"]')) || document.body;
        const text = (root && root.innerText ? root.innerText : '').replace(/\\s+/g, ' ').trim();
        const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
          .map((el) => (el.textContent || '').trim())
          .filter(Boolean)
          .slice(0, 25);
        const links = Array.from(document.querySelectorAll('a[href]'))
          .map((a) => ({
            text: (a.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
            href: a.href,
          }))
          .filter((l) => l.text && /^https?:/i.test(l.href))
          .slice(0, 40);
        const formFields = Array.from(document.querySelectorAll('input, select, textarea'))
          .map((el, idx) => {
            const id = el.id || ('f_' + idx);
            const lblEl = el.id ? document.querySelector('label[for="' + el.id.replace(/"/g, '') + '"]') : null;
            const lbl = lblEl && lblEl.textContent ? lblEl.textContent.trim() : '';
            return {
              id,
              name: el.getAttribute('name') || id,
              label: lbl || el.getAttribute('aria-label') || el.getAttribute('placeholder') || id,
              type: el.getAttribute('type') || el.tagName.toLowerCase(),
            };
          })
          .slice(0, 30);
        return {
          language: document.documentElement.lang || 'unknown',
          text,
          headings,
          links,
          formFields,
        };
      })`,
      Boolean(opts.mainOnly),
    );

    return {
      url: p.url(),
      title: await p.title(),
      language: raw.language,
      text: raw.text.slice(0, maxChars),
      headings: raw.headings,
      links: raw.links,
      formFields: raw.formFields,
    };
  }

  async findLinks(query: string): Promise<Array<{ text: string; href: string }>> {
    const snap = await this.readPage();
    const needle = query.trim().toLowerCase();
    return snap.links.filter(
      (l) => l.text.toLowerCase().includes(needle) || l.href.toLowerCase().includes(needle),
    );
  }

  async getCachedTranslation(text: string, targetLang: string): Promise<string | undefined> {
    return this.translationCache.get(`${targetLang}:${text.slice(0, 120)}`);
  }

  setCachedTranslation(text: string, targetLang: string, translated: string): void {
    this.translationCache.set(`${targetLang}:${text.slice(0, 120)}`, translated);
  }

  async tabList(): Promise<Array<{ index: number; url: string; title: string }>> {
    if (!this.context) return [];
    const pages = this.context.pages();
    return Promise.all(
      pages.map(async (pg, index) => ({ index, url: pg.url(), title: await pg.title().catch(() => '') })),
    );
  }

  async newTab(url?: string): Promise<number> {
    if (!this.context) throw new Error('Browser not open');
    const pg = await this.context.newPage();
    this.page = pg;
    if (url) await pg.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    return this.context.pages().length - 1;
  }

  async switchTab(index: number): Promise<void> {
    if (!this.context) throw new Error('Browser not open');
    const target = this.context.pages()[index];
    if (!target) throw new Error(`Tab index ${index} out of range`);
    this.page = target;
    await target.bringToFront();
  }

  async closeTab(index?: number): Promise<void> {
    if (!this.context) return;
    const pages = this.context.pages();
    const target = index !== undefined ? pages[index] : this.page;
    if (target && !target.isClosed()) {
      await target.close();
    }
    this.page = this.context.pages()[0] ?? null;
  }

  async getInteractiveElements(max = 45): Promise<BrowserInteractiveElement[]> {
    const p = this.requirePage();
    return p.evaluate<BrowserInteractiveElement[], number>(
      `((limit) => {
        const sensitiveRe = /\\b(otp|one[- ]time|cvv|card\\s*number|pin|aadhaar|pan\\s*card|password|passcode)\\b/i;
        const nodes = Array.from(document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="option"], [role="searchbox"], [role="menuitem"]'));
        const out = [];
        for (const el of nodes) {
          if (out.length >= limit) break;
          const rect = el.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) continue;
          const tag = el.tagName.toLowerCase();
          const type = (el.getAttribute('type') || '').toLowerCase();
          const role = (el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'button' ? 'button' : tag === 'input' ? (type === 'search' ? 'searchbox' : 'textbox') : tag)).toLowerCase();
          const id = el.id || '';
          const lblEl = id ? document.querySelector('label[for="' + id.replace(/"/g, '') + '"]') : null;
          const rawLabel = (lblEl && lblEl.textContent) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || el.getAttribute('title') || el.getAttribute('name') || '';
          const label = rawLabel.replace(/\\s+/g, ' ').trim().slice(0, 90);
          if (!label && tag !== 'input') continue;
          const isPassword = type === 'password';
          const isSensitive = isPassword || sensitiveRe.test(label + ' ' + (el.getAttribute('name') || '') + ' ' + (el.getAttribute('autocomplete') || ''));
          const disabled = Boolean(el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true');
          out.push({
            index: out.length,
            tag,
            role,
            label: isPassword ? '[PASSWORD FIELD]' : (label || type || tag),
            type: type || undefined,
            href: tag === 'a' && /^https?:/i.test(el.href || '') ? el.href : undefined,
            isPassword,
            isSensitive,
            disabled,
          });
        }
        return out;
      })`,
      max,
    );
  }

  async hasCaptchaOrOtpGate(): Promise<string | null> {
    const p = this.requirePage();
    return p.evaluate<string | null>(`(() => {
      const txt = ((document.title || '') + ' ' + (document.body ? document.body.innerText.slice(0, 2000) : '')).toLowerCase();
      if (/recaptcha|hcaptcha|verify you are human|checking your browser|turnstile|solve the captcha/.test(txt)) {
        return 'CAPTCHA/anti-bot verification gate detected — user must complete it manually.';
      }
      if (/enter otp|one[- ]time password|verification code sent/.test(txt)) {
        return 'OTP verification detected — user must enter the code manually.';
      }
      return null;
    })()`);
  }

  async clickElement(opts: {
    text?: string;
    role?: string;
    index?: number;
  }): Promise<{ ok: boolean; message: string; needsUserConfirmation?: boolean; urlAfter?: string; titleAfter?: string }> {
    const p = this.requirePage();
    const gate = await this.hasCaptchaOrOtpGate().catch(() => null);
    if (gate) return { ok: false, message: gate };

    const elements = await this.getInteractiveElements(60);
    let chosen: BrowserInteractiveElement | undefined;
    if (opts.index !== undefined) {
      chosen = elements.find((e) => e.index === opts.index);
    } else if (opts.text) {
      const needle = opts.text.trim().toLowerCase();
      chosen =
        elements.find((e) => e.label.toLowerCase() === needle && (!opts.role || e.role === opts.role.toLowerCase())) ??
        elements.find((e) => e.label.toLowerCase().includes(needle) && (!opts.role || e.role === opts.role.toLowerCase()));
    }
    if (!chosen) {
      const available = elements.slice(0, 12).map((e) => `[${e.index}:${e.role}] "${e.label}"`).join(', ');
      return {
        ok: false,
        message: `Target element not found on current page (precondition failed). Visible elements: ${available || '(none)'}`,
      };
    }
    if (chosen.disabled) {
      return { ok: false, message: `Element "${chosen.label}" is disabled — did not click.` };
    }
    if (chosen.isSensitive) {
      return { ok: false, message: `Refused to interact with sensitive field "${chosen.label}".` };
    }
    if (/\b(send|pay|buy now|place order|checkout|book|submit|delete|remove account|transfer)\b/i.test(chosen.label)) {
      return {
        ok: false,
        needsUserConfirmation: true,
        message: `Risky button "${chosen.label}" requires explicit user confirmation before clicking.`,
      };
    }

    // Click by exact verified locator (zero coordinate guessing)
    const locator = chosen.role === 'link'
      ? p.getByRole('link', { name: chosen.label, exact: false }).first()
      : chosen.role === 'button'
        ? p.getByRole('button', { name: chosen.label, exact: false }).first()
        : p.getByText(chosen.label, { exact: false }).first();
    await locator.click({ timeout: 5000 });
    await p.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => undefined);
    return {
      ok: true,
      message: `Clicked [${chosen.index}:${chosen.role}] "${chosen.label}".`,
      urlAfter: p.url(),
      titleAfter: await p.title().catch(() => ''),
    };
  }

  async typeInElement(opts: {
    target: string;
    text: string;
    pressEnter?: boolean;
  }): Promise<{ ok: boolean; message: string }> {
    const p = this.requirePage();
    const gate = await this.hasCaptchaOrOtpGate().catch(() => null);
    if (gate) return { ok: false, message: gate };

    const elements = await this.getInteractiveElements(60);
    const needle = opts.target.trim().toLowerCase();
    const input = elements.find(
      (e) =>
        (e.tag === 'input' || e.tag === 'textarea' || e.role === 'searchbox' || e.role === 'textbox') &&
        (e.label.toLowerCase().includes(needle) || (needle === 'search' && e.role === 'searchbox')),
    );
    if (!input) {
      const inputs = elements
        .filter((e) => e.tag === 'input' || e.tag === 'textarea' || e.role === 'searchbox' || e.role === 'textbox')
        .slice(0, 8)
        .map((e) => `"${e.label}"`)
        .join(', ');
      return {
        ok: false,
        message: `Input "${opts.target}" not found on page. Available inputs: ${inputs || '(none)'}`,
      };
    }
    if (input.isPassword || input.isSensitive) {
      return { ok: false, message: `Refused to type into password/sensitive field "${input.label}".` };
    }
    if (input.disabled) {
      return { ok: false, message: `Input "${input.label}" is disabled.` };
    }

    const loc = p.getByPlaceholder(input.label, { exact: false }).or(p.getByLabel(input.label, { exact: false })).or(p.getByRole(input.role === 'searchbox' ? 'searchbox' : 'textbox', { name: input.label, exact: false })).first();
    await loc.fill(opts.text, { timeout: 5000 });
    if (opts.pressEnter) {
      await loc.press('Enter');
      await p.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => undefined);
    }
    return {
      ok: true,
      message: `Typed ${opts.text.length} chars into "${input.label}"${opts.pressEnter ? ' and pressed Enter' : ''}.`,
    };
  }

  async close(): Promise<void> {
    if (this.isCdpAttached) {
      // Gently disconnect without killing the user's open Chrome/Edge
      await this.cdpBrowser?.close().catch(() => undefined);
      this.cdpBrowser = null;
      this.isCdpAttached = false;
      this.context = null;
      this.page = null;
      return;
    }
    if (this.context) {
      await this.context.close().catch(() => undefined);
      this.context = null;
      this.page = null;
    }
  }
}
