import type { WindowInfo } from '../../shared/types';
import { resolveApp, validateSafeUrl } from './apps';
import type { DesktopDriver, DisplayBounds, FocusedFieldInfo, ScreenshotResult } from './driver';
import { computeScreenHash } from './screenshot';

export interface MockActionLog {
  action: string;
  args: Record<string, unknown>;
  timestamp: string;
}

export class MockDesktopDriver implements DesktopDriver {
  readonly name = 'mock';
  private activeWindowTitle = 'Desktop';
  private windows: WindowInfo[] = [
    { id: 'win_1', title: 'Desktop', processName: 'explorer', isActive: true },
  ];
  private clipboard = '';
  private typedBuffer = '';
  private scrollOffset = 0;
  private pointer = { x: 500, y: 500 };
  private screenRevision = 0;
  private focusedField: FocusedFieldInfo = { isPassword: false };
  private visibleText = '';
  private freezeNextChange = false;
  readonly actions: MockActionLog[] = [];
  readonly openedUrls: string[] = [];

  setFocusedField(field: FocusedFieldInfo): void {
    this.focusedField = field;
  }

  setVisibleText(text: string): void {
    this.visibleText = text;
    this.screenRevision++;
  }

  setFreezeNextChange(freeze: boolean): void {
    this.freezeNextChange = freeze;
  }

  getTypedBuffer(): string {
    return this.typedBuffer;
  }

  getScrollOffset(): number {
    return this.scrollOffset;
  }

  getActiveWindowTitle(): string {
    return this.activeWindowTitle;
  }

  private bumpRevision(): void {
    if (this.freezeNextChange) {
      this.freezeNextChange = false;
      return;
    }
    this.screenRevision++;
  }

  async getPrimaryDisplay(): Promise<DisplayBounds> {
    return { x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1 };
  }

  async screenshot(): Promise<ScreenshotResult> {
    const statePayload = JSON.stringify({
      rev: this.screenRevision,
      win: this.activeWindowTitle,
      typed: this.typedBuffer,
      scroll: this.scrollOffset,
      text: this.visibleText,
    });
    const base64 = Buffer.from(statePayload, 'utf8').toString('base64');
    return {
      base64,
      mimeType: 'image/png',
      width: 1280,
      height: 720,
      hash: computeScreenHash(statePayload),
      activeWindowTitle: this.activeWindowTitle,
      visibleText: this.visibleText || undefined,
      uiElements: [
        { label: 'Search', x: 500, y: 120 },
        { label: 'Address Bar', x: 450, y: 60 },
        { label: 'Main Editor', x: 500, y: 500 },
      ],
    };
  }

  async click(opts: {
    x?: number;
    y?: number;
    target?: string;
    button?: 'left' | 'right' | 'middle';
    double?: boolean;
  }): Promise<{ ok: boolean; message: string }> {
    this.actions.push({ action: 'click', args: { ...opts }, timestamp: new Date().toISOString() });
    if (opts.x !== undefined && opts.y !== undefined) {
      this.pointer = { x: opts.x, y: opts.y };
    }
    this.bumpRevision();
    return {
      ok: true,
      message: `Clicked ${opts.target ?? `(${opts.x ?? this.pointer.x}, ${opts.y ?? this.pointer.y})`}`,
    };
  }

  async move(x: number, y: number): Promise<{ ok: boolean; message: string }> {
    this.actions.push({ action: 'move', args: { x, y }, timestamp: new Date().toISOString() });
    this.pointer = { x, y };
    return { ok: true, message: `Moved pointer to (${x}, ${y})` };
  }

  async drag(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): Promise<{ ok: boolean; message: string }> {
    this.actions.push({
      action: 'drag',
      args: { fromX, fromY, toX, toY },
      timestamp: new Date().toISOString(),
    });
    this.pointer = { x: toX, y: toY };
    this.bumpRevision();
    return { ok: true, message: `Dragged (${fromX},${fromY}) -> (${toX},${toY})` };
  }

  async type(text: string, pressEnter = false): Promise<{ ok: boolean; message: string }> {
    if (this.focusedField.isPassword) {
      return { ok: false, message: 'Refused: focused field is a password input' };
    }
    this.actions.push({
      action: 'type',
      args: { length: text.length, pressEnter },
      timestamp: new Date().toISOString(),
    });
    this.typedBuffer += text + (pressEnter ? '\n' : '');
    this.bumpRevision();
    return { ok: true, message: `Typed ${text.length} chars` };
  }

  async key(combo: string): Promise<{ ok: boolean; message: string }> {
    this.actions.push({ action: 'key', args: { combo }, timestamp: new Date().toISOString() });
    this.bumpRevision();
    return { ok: true, message: `Pressed ${combo}` };
  }

  async scroll(
    direction: 'up' | 'down' | 'left' | 'right',
    amount = 4,
  ): Promise<{ ok: boolean; message: string }> {
    this.actions.push({
      action: 'scroll',
      args: { direction, amount },
      timestamp: new Date().toISOString(),
    });
    this.scrollOffset += direction === 'down' ? amount : direction === 'up' ? -amount : 0;
    this.bumpRevision();
    return { ok: true, message: `Scrolled ${direction} by ${amount}` };
  }

  async openApp(name: string): Promise<{ ok: boolean; message: string }> {
    this.actions.push({ action: 'open_app', args: { name }, timestamp: new Date().toISOString() });
    const resolved = resolveApp(name);
    if (resolved.kind === 'url') {
      return this.openUrl(resolved.target);
    }
    this.activeWindowTitle = resolved.label;
    this.windows = this.windows.map((w) => ({ ...w, isActive: false }));
    this.windows.push({
      id: `win_${this.windows.length + 1}`,
      title: resolved.label,
      processName: resolved.target,
      isActive: true,
    });
    this.bumpRevision();
    return { ok: true, message: `Opened ${resolved.label}` };
  }

  async focusWindow(title: string): Promise<{ ok: boolean; message: string }> {
    this.actions.push({
      action: 'focus_window',
      args: { title },
      timestamp: new Date().toISOString(),
    });
    const found = this.windows.find((w) => w.title.toLowerCase().includes(title.toLowerCase()));
    if (!found) {
      return { ok: false, message: `Window not found: ${title}` };
    }
    this.activeWindowTitle = found.title;
    this.windows = this.windows.map((w) => ({ ...w, isActive: w.id === found.id }));
    this.bumpRevision();
    return { ok: true, message: `Focused ${found.title}` };
  }

  async wait(ms: number): Promise<{ ok: boolean; message: string }> {
    this.actions.push({ action: 'wait', args: { ms }, timestamp: new Date().toISOString() });
    await new Promise((r) => setTimeout(r, Math.min(ms, 20)));
    return { ok: true, message: `Waited ${ms}ms` };
  }

  async readClipboard(): Promise<string> {
    this.actions.push({ action: 'read_clipboard', args: {}, timestamp: new Date().toISOString() });
    return this.clipboard;
  }

  async writeClipboard(text: string): Promise<{ ok: boolean; message: string }> {
    this.actions.push({
      action: 'write_clipboard',
      args: { length: text.length },
      timestamp: new Date().toISOString(),
    });
    this.clipboard = text;
    return { ok: true, message: `Copied ${text.length} chars to clipboard` };
  }

  async listWindows(): Promise<WindowInfo[]> {
    return [...this.windows];
  }

  async openUrl(url: string): Promise<{ ok: boolean; message: string }> {
    const safe = validateSafeUrl(url);
    this.actions.push({ action: 'open_url', args: { url: safe }, timestamp: new Date().toISOString() });
    this.openedUrls.push(safe);
    this.activeWindowTitle = `Browser - ${new URL(safe).hostname}`;
    this.bumpRevision();
    return { ok: true, message: `Opened ${safe}` };
  }

  async getFocusedField(): Promise<FocusedFieldInfo> {
    return this.focusedField;
  }
}
