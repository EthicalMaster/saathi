import type { RunningAppInfo, WindowInfo } from '../../shared/types';
import { resolveApp, resolveCloseTargets, validateSafeUrl } from './apps';
import type { ActionResult, DesktopDriver, DisplayBounds, FocusedFieldInfo, ScreenshotResult } from './driver';
import { resolveKnownFolder, resolveSettingsUri } from './system';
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
  private simulateUnsavedDialog = false;
  private simulateAutoIndent = false;
  private simulateMangledPaste = false;
  private simulateAutocompletePopup = false;
  private selectedAll = false;
  private volumeLevel = 50;
  private muted = false;
  private brightnessLevel = 70;
  readonly actions: MockActionLog[] = [];
  readonly openedUrls: string[] = [];

  setSimulateUnsavedDialog(enabled: boolean): void {
    this.simulateUnsavedDialog = enabled;
  }

  setSimulateAutoIndent(enabled: boolean): void {
    this.simulateAutoIndent = enabled;
  }

  setSimulateMangledPaste(enabled: boolean): void {
    this.simulateMangledPaste = enabled;
  }

  setSimulateAutocompletePopup(enabled: boolean): void {
    this.simulateAutocompletePopup = enabled;
  }

  setTypedBuffer(text: string): void {
    this.typedBuffer = text;
    this.selectedAll = false;
    this.bumpRevision();
  }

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
    let incoming = text + (pressEnter ? '\n' : '');
    if (this.simulateAutoIndent && incoming.includes('\n')) {
      // Simulate auto-indenting editors like IDLE: newline inherits previous line's indentation,
      // compounding with the incoming line's own leading whitespace (staircase bug!).
      let currentIndent = '';
      let out = '';
      const lines = incoming.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const combined = i === 0 ? line : currentIndent + line;
        out += (i === 0 ? '' : '\n') + combined;
        const m = combined.match(/^(\s*)/);
        currentIndent = m?.[1] ?? '';
        if (combined.trimEnd().endsWith(':')) {
          currentIndent += '    ';
        }
      }
      incoming = out;
    }
    this.typedBuffer = this.selectedAll ? incoming : this.typedBuffer + incoming;
    this.selectedAll = false;
    this.bumpRevision();
    return { ok: true, message: `Typed ${text.length} chars` };
  }

  async key(combo: string): Promise<{ ok: boolean; message: string }> {
    this.actions.push({ action: 'key', args: { combo }, timestamp: new Date().toISOString() });
    const norm = combo.toLowerCase().replace(/\s+/g, '');
    if (norm === 'escape' || norm === 'esc') {
      this.simulateAutocompletePopup = false;
    } else if (norm === 'ctrl+a' || norm === 'cmdorctrl+a') {
      this.selectedAll = true;
    } else if (norm === 'ctrl+c' || norm === 'cmdorctrl+c') {
      if (this.selectedAll || this.typedBuffer.length > 0) {
        this.clipboard = this.typedBuffer;
      }
    } else if (norm === 'ctrl+v' || norm === 'cmdorctrl+v') {
      let pasted = this.clipboard;
      if (this.simulateAutocompletePopup) {
        pasted = `[POPUP_INTERCEPTED]${pasted}`;
      }
      if (this.simulateMangledPaste) {
        pasted = pasted.slice(0, Math.max(1, Math.floor(pasted.length / 2)));
      }
      this.typedBuffer = this.selectedAll ? pasted : this.typedBuffer + pasted;
      this.selectedAll = false;
    }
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

  async focusWindow(title: string): Promise<ActionResult> {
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
    this.windows = this.windows.map((w) => ({
      ...w,
      isActive: w.id === found.id,
      state: w.id === found.id && w.state === 'minimized' ? 'normal' : w.state,
    }));
    this.bumpRevision();
    return { ok: true, message: `Focused ${found.title}` };
  }

  private findTargetWindow(title?: string): WindowInfo | undefined {
    if (title) {
      const needle = title.toLowerCase();
      return this.windows.find(
        (w) =>
          w.title.toLowerCase().includes(needle) || w.processName.toLowerCase().includes(needle),
      );
    }
    return this.windows.find((w) => w.isActive) ?? this.windows[0];
  }

  async closeWindow(title?: string): Promise<ActionResult> {
    this.actions.push({
      action: 'close_window',
      args: { title: title ?? 'active' },
      timestamp: new Date().toISOString(),
    });
    const target = this.findTargetWindow(title);
    if (!target) {
      return { ok: false, message: title ? `Window not found: ${title}` : 'No open window to close' };
    }
    if (this.simulateUnsavedDialog) {
      return {
        ok: false,
        needsUserConfirmation: true,
        message: `Unsaved changes dialog detected while closing "${target.title}". Stopped — please save or confirm before closing.`,
      };
    }
    this.windows = this.windows.filter((w) => w.id !== target.id);
    if (this.windows.length > 0 && !this.windows.some((w) => w.isActive)) {
      const next = this.windows[this.windows.length - 1]!;
      next.isActive = true;
      this.activeWindowTitle = next.title;
    } else if (this.windows.length === 0) {
      this.activeWindowTitle = 'Desktop';
    }
    this.bumpRevision();
    return { ok: true, message: `Closed window "${target.title}" gracefully (WM_CLOSE)` };
  }

  async closeApp(name: string): Promise<ActionResult> {
    this.actions.push({
      action: 'close_app',
      args: { name },
      timestamp: new Date().toISOString(),
    });
    const { processNames, titleHints } = resolveCloseTargets(name);
    const matches = this.windows.filter((w) => {
      const p = w.processName.toLowerCase().replace(/\.exe$/i, '');
      const t = w.title.toLowerCase();
      return (
        titleHints.some((hint) => t.includes(hint)) ||
        (processNames.includes(p) && titleHints.some((hint) => t.includes(hint))) ||
        processNames.some((pn) => p === pn)
      );
    });
    if (matches.length === 0) {
      return { ok: false, message: `No running window matched "${name}"` };
    }
    if (this.simulateUnsavedDialog) {
      return {
        ok: false,
        needsUserConfirmation: true,
        message: `Unsaved changes dialog detected while closing "${matches[0]!.title}". Stopped — please save or confirm before closing.`,
      };
    }
    const ids = new Set(matches.map((m) => m.id));
    this.windows = this.windows.filter((w) => !ids.has(w.id));
    if (this.windows.length > 0 && !this.windows.some((w) => w.isActive)) {
      const next = this.windows[this.windows.length - 1]!;
      next.isActive = true;
      this.activeWindowTitle = next.title;
    } else if (this.windows.length === 0) {
      this.activeWindowTitle = 'Desktop';
    }
    this.bumpRevision();
    return { ok: true, message: `Closed ${matches.length} window(s) for "${name}" gracefully` };
  }

  async forceClose(name: string): Promise<ActionResult> {
    this.actions.push({
      action: 'force_close',
      args: { name },
      timestamp: new Date().toISOString(),
    });
    const { processNames, titleHints } = resolveCloseTargets(name);
    const before = this.windows.length;
    this.windows = this.windows.filter((w) => {
      const p = w.processName.toLowerCase().replace(/\.exe$/i, '');
      const t = w.title.toLowerCase();
      return !(processNames.includes(p) || titleHints.some((h) => t.includes(h)));
    });
    if (this.windows.length === before) {
      return { ok: false, message: `No running process matched "${name}"` };
    }
    this.bumpRevision();
    return { ok: true, message: `Force closed "${name}"` };
  }

  async minimizeWindow(title?: string): Promise<ActionResult> {
    this.actions.push({
      action: 'minimize_window',
      args: { title: title ?? 'active' },
      timestamp: new Date().toISOString(),
    });
    const target = this.findTargetWindow(title);
    if (!target) return { ok: false, message: `Window not found: ${title ?? 'active'}` };
    target.state = 'minimized';
    target.isActive = false;
    this.bumpRevision();
    return { ok: true, message: `Minimized "${target.title}"` };
  }

  async maximizeWindow(title?: string): Promise<ActionResult> {
    this.actions.push({
      action: 'maximize_window',
      args: { title: title ?? 'active' },
      timestamp: new Date().toISOString(),
    });
    const target = this.findTargetWindow(title);
    if (!target) return { ok: false, message: `Window not found: ${title ?? 'active'}` };
    target.state = 'maximized';
    this.bumpRevision();
    return { ok: true, message: `Maximized "${target.title}"` };
  }

  async restoreWindow(title?: string): Promise<ActionResult> {
    this.actions.push({
      action: 'restore_window',
      args: { title: title ?? 'active' },
      timestamp: new Date().toISOString(),
    });
    const target = this.findTargetWindow(title);
    if (!target) return { ok: false, message: `Window not found: ${title ?? 'active'}` };
    target.state = 'normal';
    target.isActive = true;
    this.activeWindowTitle = target.title;
    this.bumpRevision();
    return { ok: true, message: `Restored "${target.title}"` };
  }

  async snapWindow(side: 'left' | 'right', title?: string): Promise<ActionResult> {
    this.actions.push({
      action: 'snap_window',
      args: { side, title: title ?? 'active' },
      timestamp: new Date().toISOString(),
    });
    const target = this.findTargetWindow(title);
    if (!target) return { ok: false, message: `Window not found: ${title ?? 'active'}` };
    target.state = 'normal';
    target.bounds =
      side === 'left'
        ? { x: 0, y: 0, width: 960, height: 1080 }
        : { x: 960, y: 0, width: 960, height: 1080 };
    this.bumpRevision();
    return { ok: true, message: `Snapped "${target.title}" to ${side}` };
  }

  async showDesktop(): Promise<ActionResult> {
    this.actions.push({ action: 'show_desktop', args: {}, timestamp: new Date().toISOString() });
    this.windows = this.windows.map((w) => ({ ...w, state: 'minimized', isActive: false }));
    this.activeWindowTitle = 'Desktop';
    this.bumpRevision();
    return { ok: true, message: 'Showing desktop' };
  }

  async switchWindow(direction: 'next' | 'prev' = 'next', title?: string): Promise<ActionResult> {
    if (title) return this.focusWindow(title);
    this.actions.push({
      action: 'switch_window',
      args: { direction },
      timestamp: new Date().toISOString(),
    });
    if (this.windows.length === 0) return { ok: false, message: 'No windows open' };
    const idx = Math.max(0, this.windows.findIndex((w) => w.isActive));
    const nextIdx =
      direction === 'prev'
        ? (idx - 1 + this.windows.length) % this.windows.length
        : (idx + 1) % this.windows.length;
    this.windows = this.windows.map((w, i) => ({ ...w, isActive: i === nextIdx }));
    this.activeWindowTitle = this.windows[nextIdx]!.title;
    this.bumpRevision();
    return { ok: true, message: `Switched to "${this.activeWindowTitle}"` };
  }

  async listRunningApps(): Promise<RunningAppInfo[]> {
    const grouped = new Map<string, string[]>();
    for (const w of this.windows) {
      const list = grouped.get(w.processName) ?? [];
      list.push(w.title);
      grouped.set(w.processName, list);
    }
    return [...grouped.entries()].map(([processName, titles]) => ({
      processName,
      windowCount: titles.length,
      titles,
    }));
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
    const title = `Browser - ${new URL(safe).hostname}`;
    this.activeWindowTitle = title;
    this.windows = this.windows.map((w) => ({ ...w, isActive: false }));
    this.windows.push({
      id: `win_${this.windows.length + 1}`,
      title,
      processName: 'msedge',
      isActive: true,
      state: 'normal',
    });
    this.bumpRevision();
    return { ok: true, message: `Opened ${safe}` };
  }

  async volumeUp(steps = 2): Promise<ActionResult> {
    this.volumeLevel = Math.min(100, this.volumeLevel + steps * 2);
    this.actions.push({ action: 'volume_up', args: { steps, level: this.volumeLevel }, timestamp: new Date().toISOString() });
    return { ok: true, message: `Volume increased to ${this.volumeLevel}%` };
  }

  async volumeDown(steps = 2): Promise<ActionResult> {
    this.volumeLevel = Math.max(0, this.volumeLevel - steps * 2);
    this.actions.push({ action: 'volume_down', args: { steps, level: this.volumeLevel }, timestamp: new Date().toISOString() });
    return { ok: true, message: `Volume decreased to ${this.volumeLevel}%` };
  }

  async volumeSet(level: number): Promise<ActionResult> {
    this.volumeLevel = Math.max(0, Math.min(100, Math.round(level)));
    this.actions.push({ action: 'volume_set', args: { level: this.volumeLevel }, timestamp: new Date().toISOString() });
    return { ok: true, message: `Volume set to ${this.volumeLevel}%` };
  }

  async volumeMute(): Promise<ActionResult> {
    this.muted = !this.muted;
    this.actions.push({ action: 'volume_mute', args: { muted: this.muted }, timestamp: new Date().toISOString() });
    return { ok: true, message: this.muted ? 'Audio muted' : 'Audio unmuted' };
  }

  async mediaControl(action: 'play_pause' | 'next' | 'prev' | 'stop'): Promise<ActionResult> {
    this.actions.push({ action: 'media_control', args: { action }, timestamp: new Date().toISOString() });
    return { ok: true, message: `Media ${action}` };
  }

  async brightnessSet(level: number): Promise<ActionResult> {
    this.brightnessLevel = Math.max(0, Math.min(100, Math.round(level)));
    this.actions.push({ action: 'brightness_set', args: { level: this.brightnessLevel }, timestamp: new Date().toISOString() });
    return { ok: true, message: `Brightness set to ${this.brightnessLevel}%` };
  }

  async openSettings(page: string): Promise<ActionResult> {
    const uri = resolveSettingsUri(page);
    this.actions.push({ action: 'open_settings', args: { page, uri }, timestamp: new Date().toISOString() });
    this.activeWindowTitle = `Settings - ${page}`;
    this.bumpRevision();
    return { ok: true, message: `Opened ${uri}` };
  }

  async openFolder(target: string): Promise<ActionResult> {
    const resolved = resolveKnownFolder(target);
    this.actions.push({ action: 'open_folder', args: { target, resolved }, timestamp: new Date().toISOString() });
    this.activeWindowTitle = `Explorer - ${resolved}`;
    this.bumpRevision();
    return { ok: true, message: `Opened folder "${resolved}"` };
  }

  async lockScreen(): Promise<ActionResult> {
    this.actions.push({ action: 'lock_screen', args: {}, timestamp: new Date().toISOString() });
    return { ok: true, message: 'Screen locked (mock)' };
  }

  async sleepPc(): Promise<ActionResult> {
    this.actions.push({ action: 'sleep_pc', args: {}, timestamp: new Date().toISOString() });
    return { ok: true, message: 'PC entering sleep (mock)' };
  }

  async getFocusedField(): Promise<FocusedFieldInfo> {
    return this.focusedField;
  }
}
