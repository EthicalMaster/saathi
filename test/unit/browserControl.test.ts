import { describe, expect, it } from 'vitest';
import {
  BROWSER_SHORTCUTS,
  buildSearchUrl,
  buildYouTubeSearchUrl,
  executeBrowserShortcut,
} from '../../src/main/desktop/browser';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';

describe('Browser control', () => {
  it('builds safe URLs for Google, Bing, DuckDuckGo, and YouTube search', () => {
    expect(buildSearchUrl('lofi music', 'google')).toBe(
      'https://www.google.com/search?q=lofi%20music',
    );
    expect(buildSearchUrl('weather delhi', 'bing')).toBe(
      'https://www.bing.com/search?q=weather%20delhi',
    );
    expect(buildSearchUrl('typescript', 'duckduckgo')).toBe(
      'https://duckduckgo.com/?q=typescript',
    );
    expect(buildYouTubeSearchUrl('lofi hip hop')).toBe(
      'https://www.youtube.com/results?search_query=lofi%20hip%20hop',
    );
  });

  it('sends standard Edge/Chrome shortcuts and focuses browser window when open', async () => {
    const driver = new MockDesktopDriver();
    await driver.openApp('chrome');
    await driver.openApp('notepad'); // notepad is now active, chrome is in background

    const res = await executeBrowserShortcut(driver, 'new_tab');
    expect(res.ok).toBe(true);
    expect(res.message).toContain(BROWSER_SHORTCUTS.new_tab);
    expect(driver.actions.some((a) => a.action === 'focus_window')).toBe(true);
    expect(driver.actions.some((a) => a.action === 'key' && a.args['combo'] === 'Ctrl+t')).toBe(
      true,
    );

    expect((await executeBrowserShortcut(driver, 'close_tab')).ok).toBe(true);
    expect((await executeBrowserShortcut(driver, 'next_tab')).ok).toBe(true);
    expect((await executeBrowserShortcut(driver, 'prev_tab')).ok).toBe(true);
    expect((await executeBrowserShortcut(driver, 'reload_tab')).ok).toBe(true);
    expect((await executeBrowserShortcut(driver, 'browser_back')).ok).toBe(true);
    expect((await executeBrowserShortcut(driver, 'browser_forward')).ok).toBe(true);
    expect((await executeBrowserShortcut(driver, 'focus_address_bar')).ok).toBe(true);
  });
});
