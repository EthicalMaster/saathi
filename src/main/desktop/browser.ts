import type { ActionResult, DesktopDriver } from './driver';
import { validateSafeUrl } from './apps';

export type SearchEngine = 'google' | 'bing' | 'duckduckgo';

export type BrowserShortcutAction =
  | 'new_tab'
  | 'close_tab'
  | 'next_tab'
  | 'prev_tab'
  | 'reload_tab'
  | 'browser_back'
  | 'browser_forward'
  | 'focus_address_bar';

export const BROWSER_SHORTCUTS: Record<BrowserShortcutAction, string> = {
  new_tab: 'Ctrl+t',
  close_tab: 'Ctrl+w',
  next_tab: 'Ctrl+Tab',
  prev_tab: 'Ctrl+Shift+Tab',
  reload_tab: 'Ctrl+r',
  browser_back: 'Alt+Left',
  browser_forward: 'Alt+Right',
  focus_address_bar: 'Ctrl+l',
};

export function buildSearchUrl(query: string, engine: SearchEngine = 'google'): string {
  const encoded = encodeURIComponent(query.trim());
  switch (engine) {
    case 'bing':
      return validateSafeUrl(`https://www.bing.com/search?q=${encoded}`);
    case 'duckduckgo':
      return validateSafeUrl(`https://duckduckgo.com/?q=${encoded}`);
    case 'google':
    default:
      return validateSafeUrl(`https://www.google.com/search?q=${encoded}`);
  }
}

export function buildYouTubeSearchUrl(query: string): string {
  const encoded = encodeURIComponent(query.trim());
  return validateSafeUrl(`https://www.youtube.com/results?search_query=${encoded}`);
}

export async function focusBrowserIfOpen(driver: DesktopDriver): Promise<string | undefined> {
  const windows = await driver.listWindows().catch(() => []);
  const browserWin = windows.find((w) => {
    const p = w.processName.toLowerCase();
    const t = w.title.toLowerCase();
    return (
      p === 'msedge' ||
      p === 'chrome' ||
      p === 'firefox' ||
      p === 'brave' ||
      t.includes('edge') ||
      t.includes('chrome')
    );
  });
  if (browserWin && !browserWin.isActive) {
    await driver.focusWindow(browserWin.title);
    await driver.wait(120);
  }
  return browserWin?.title;
}

export async function executeBrowserShortcut(
  driver: DesktopDriver,
  action: BrowserShortcutAction,
): Promise<ActionResult> {
  const browserTitle = await focusBrowserIfOpen(driver);
  const combo = BROWSER_SHORTCUTS[action];
  const res = await driver.key(combo);
  return {
    ok: res.ok,
    message: res.ok
      ? `${action.replace(/_/g, ' ')} (${combo})${browserTitle ? ` in "${browserTitle}"` : ''}`
      : res.message,
  };
}
