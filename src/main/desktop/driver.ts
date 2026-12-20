import type { RunningAppInfo, WindowInfo } from '../../shared/types';

export interface ActionResult {
  ok: boolean;
  message: string;
  /** Set when an unsaved-changes dialog stopped a graceful close and requires user decision. */
  needsUserConfirmation?: boolean;
}

export interface DisplayBounds {
  /** Logical origin X in virtual desktop coordinates */
  x: number;
  /** Logical origin Y in virtual desktop coordinates */
  y: number;
  /** Logical width */
  width: number;
  /** Logical height */
  height: number;
  /** DPI scale factor (1.0 = 100%, 1.25 = 125%, 1.5 = 150%, 2.0 = 200%) */
  scaleFactor: number;
}

export interface ScreenshotResult {
  base64: string;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  hash: string;
  activeWindowTitle?: string;
  uiElements?: Array<{ label: string; x: number; y: number; isPassword?: boolean }>;
  /** Optional raw text scraped/OCR'd from screen for injection defense testing */
  visibleText?: string;
}

export interface FocusedFieldInfo {
  isPassword: boolean;
  label?: string;
  controlType?: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface DesktopDriver {
  readonly name: string;
  getPrimaryDisplay(): Promise<DisplayBounds>;
  screenshot(): Promise<ScreenshotResult>;
  click(opts: {
    x?: number;
    y?: number;
    target?: string;
    button?: 'left' | 'right' | 'middle';
    double?: boolean;
  }): Promise<{ ok: boolean; message: string }>;
  move(x: number, y: number): Promise<{ ok: boolean; message: string }>;
  drag(fromX: number, fromY: number, toX: number, toY: number): Promise<{ ok: boolean; message: string }>;
  type(text: string, pressEnter?: boolean): Promise<{ ok: boolean; message: string }>;
  key(combo: string): Promise<{ ok: boolean; message: string }>;
  scroll(direction: 'up' | 'down' | 'left' | 'right', amount?: number): Promise<{ ok: boolean; message: string }>;
  openApp(name: string): Promise<ActionResult>;
  focusWindow(title: string): Promise<ActionResult>;
  closeWindow(title?: string): Promise<ActionResult>;
  closeApp(name: string): Promise<ActionResult>;
  forceClose(name: string): Promise<ActionResult>;
  minimizeWindow(title?: string): Promise<ActionResult>;
  maximizeWindow(title?: string): Promise<ActionResult>;
  restoreWindow(title?: string): Promise<ActionResult>;
  snapWindow(side: 'left' | 'right', title?: string): Promise<ActionResult>;
  showDesktop(): Promise<ActionResult>;
  switchWindow(direction?: 'next' | 'prev', title?: string): Promise<ActionResult>;
  listRunningApps(): Promise<RunningAppInfo[]>;
  wait(ms: number): Promise<ActionResult>;
  readClipboard(): Promise<string>;
  writeClipboard(text: string): Promise<ActionResult>;
  listWindows(): Promise<WindowInfo[]>;
  openUrl(url: string): Promise<ActionResult>;
  volumeUp(steps?: number): Promise<ActionResult>;
  volumeDown(steps?: number): Promise<ActionResult>;
  volumeSet(level: number): Promise<ActionResult>;
  volumeMute(): Promise<ActionResult>;
  mediaControl(action: 'play_pause' | 'next' | 'prev' | 'stop'): Promise<ActionResult>;
  brightnessSet(level: number): Promise<ActionResult>;
  openSettings(page: string): Promise<ActionResult>;
  openFolder(target: string): Promise<ActionResult>;
  lockScreen(): Promise<ActionResult>;
  sleepPc(): Promise<ActionResult>;
  getFocusedField(): Promise<FocusedFieldInfo>;
}

/**
 * Convert normalized model coordinates (0..1000) to physical screen pixels
 * accounting for multi-monitor origin offset and DPI scaleFactor.
 */
export function normalizedToPhysical(
  normX: number,
  normY: number,
  display: DisplayBounds,
): Point {
  const clampedX = Math.max(0, Math.min(1000, normX));
  const clampedY = Math.max(0, Math.min(1000, normY));
  const logicalX = display.x + (clampedX / 1000) * display.width;
  const logicalY = display.y + (clampedY / 1000) * display.height;
  return {
    x: Math.round(logicalX * display.scaleFactor),
    y: Math.round(logicalY * display.scaleFactor),
  };
}

/**
 * Convert normalized coordinates (0..1000) to logical OS coordinates.
 */
export function normalizedToLogical(
  normX: number,
  normY: number,
  display: DisplayBounds,
): Point {
  const clampedX = Math.max(0, Math.min(1000, normX));
  const clampedY = Math.max(0, Math.min(1000, normY));
  return {
    x: Math.round(display.x + (clampedX / 1000) * display.width),
    y: Math.round(display.y + (clampedY / 1000) * display.height),
  };
}

/**
 * Generate smooth curved pointer path points (quadratic Bezier) for human-like motion.
 */
export function generateCurvedPath(start: Point, end: Point, steps = 12): Point[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 2 || steps <= 1) return [end];

  const offset = Math.min(40, dist * 0.12);
  const control: Point = {
    x: (start.x + end.x) / 2 - (dy / dist) * offset,
    y: (start.y + end.y) / 2 + (dx / dist) * offset,
  };

  const points: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const x = inv * inv * start.x + 2 * inv * t * control.x + t * t * end.x;
    const y = inv * inv * start.y + 2 * inv * t * control.y + t * t * end.y;
    points.push({ x: Math.round(x), y: Math.round(y) });
  }
  return points;
}
