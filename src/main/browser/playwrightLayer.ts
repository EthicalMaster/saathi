import path from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';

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
 * Shared Playwright browser layer (Phase C1) using a dedicated persistent Saathi profile
 * inside app userData. Defaults to Microsoft Edge (`msedge`), falling back to Chrome/Chromium.
 */
export class SaathiBrowserLayer {
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private readonly translationCache = new Map<string, string>();

  constructor(private readonly userDataDir: string) {}

  getProfileDir(): string {
    return path.join(this.userDataDir, 'saathi-browser-profile');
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
      `Failed to launch Saathi browser profile: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
    );
  }

  private requirePage(): Page {
    if (!this.page || this.page.isClosed()) {
      throw new Error('Saathi browser is not open. Call open() first.');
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

  async close(): Promise<void> {
    if (this.context) {
      await this.context.close().catch(() => undefined);
      this.context = null;
      this.page = null;
    }
  }
}
