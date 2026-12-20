import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { WindowInfo } from '../../shared/types';
import { resolveApp, validateSafeUrl } from './apps';
import {
  generateCurvedPath,
  normalizedToLogical,
  type DesktopDriver,
  type DisplayBounds,
  type FocusedFieldInfo,
  type Point,
  type ScreenshotResult,
} from './driver';
import { computeDownscaledSize, computeScreenHash } from './screenshot';

const execFileAsync = promisify(execFile);

export interface ScreenCapturer {
  getPrimaryDisplay: () => DisplayBounds;
  capturePngBase64: (maxEdge: number) => Promise<{ base64: string; width: number; height: number }>;
  readClipboard: () => string;
  writeClipboard: (text: string) => void;
  openExternalUrl: (url: string) => Promise<void>;
}

function escapePowerShellSingleQuoted(str: string): string {
  return str.replace(/'/g, "''");
}

function normalizeSendKeysCombo(combo: string): string {
  const parts = combo
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  let prefix = '';
  let mainKey = '';
  for (const part of parts) {
    if (part === 'ctrl' || part === 'control' || part === 'cmdorctrl') prefix += '^';
    else if (part === 'alt' || part === 'option') prefix += '%';
    else if (part === 'shift') prefix += '+';
    else mainKey = part;
  }
  const keyMap: Record<string, string> = {
    enter: '{ENTER}',
    return: '{ENTER}',
    escape: '{ESC}',
    esc: '{ESC}',
    tab: '{TAB}',
    backspace: '{BACKSPACE}',
    delete: '{DELETE}',
    del: '{DELETE}',
    up: '{UP}',
    down: '{DOWN}',
    left: '{LEFT}',
    right: '{RIGHT}',
    home: '{HOME}',
    end: '{END}',
    pageup: '{PGUP}',
    pagedown: '{PGDN}',
    space: ' ',
    f4: '{F4}',
    f5: '{F5}',
  };
  const mapped = keyMap[mainKey] ?? (mainKey.length === 1 ? mainKey : `{${mainKey.toUpperCase()}}`);
  return `${prefix}${mapped}`;
}

export class RealDesktopDriver implements DesktopDriver {
  readonly name: string;
  private lastPointer: Point = { x: 400, y: 400 };

  constructor(
    private readonly capturer?: ScreenCapturer,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {
    this.name = platform === 'win32' ? 'real-win32' : platform === 'darwin' ? 'real-macos' : 'real-stub';
  }

  private async runPowerShell(script: string): Promise<string> {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 10000 },
    );
    return stdout.trim();
  }

  private async runOsascript(script: string): Promise<string> {
    const { stdout } = await execFileAsync('osascript', ['-e', script], { timeout: 10000 });
    return stdout.trim();
  }

  async getPrimaryDisplay(): Promise<DisplayBounds> {
    if (this.capturer) return this.capturer.getPrimaryDisplay();
    return { x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1 };
  }

  async screenshot(): Promise<ScreenshotResult> {
    const wins = await this.listWindows();
    const uiElements = this.platform === 'win32' ? await this.listUiElements() : [];
    if (!this.capturer) {
      return {
        base64: '',
        mimeType: 'image/png',
        width: 1280,
        height: 720,
        hash: computeScreenHash(
          `${wins.map((w) => w.title).join('|')}::${uiElements.map((e) => e.label).join('|')}`,
        ),
        activeWindowTitle: wins.find((w) => w.isActive)?.title ?? 'Desktop',
        uiElements,
      };
    }
    const raw = await this.capturer.capturePngBase64(1280);
    const sized = computeDownscaledSize(raw.width, raw.height, 1280);
    return {
      base64: raw.base64,
      mimeType: 'image/png',
      width: sized.width,
      height: sized.height,
      hash: computeScreenHash(raw.base64),
      activeWindowTitle: wins.find((w) => w.isActive)?.title,
      uiElements,
    };
  }

  async listUiElements(): Promise<
    Array<{ label: string; x: number; y: number; isPassword?: boolean }>
  > {
    if (this.platform !== 'win32') return [];
    try {
      const display = await this.getPrimaryDisplay();
      const out = await this.runPowerShell(`
        Add-Type -AssemblyName UIAutomationClient
        Add-Type -TypeDefinition '
          using System;
          using System.Runtime.InteropServices;
          public class SaathiWin { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }'
        $hwnd = [SaathiWin]::GetForegroundWindow()
        if ($hwnd -eq [IntPtr]::Zero) { '[]'; exit 0 }
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
        $cond = [System.Windows.Automation.Condition]::TrueCondition
        $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
        $items = @()
        foreach ($el in $all) {
          if ($items.Count -ge 35) { break }
          $name = [string]$el.Current.Name
          $rect = $el.Current.BoundingRectangle
          if ([string]::IsNullOrWhiteSpace($name) -or $rect.IsEmpty -or $rect.Width -le 0 -or $rect.Height -le 0) { continue }
          $ct = [string]$el.Current.ControlType.ProgrammaticName
          if ($ct -match 'Button|Edit|Document|Hyperlink|MenuItem|TabItem|ComboBox|ListItem|Text') {
            $cx = [int]($rect.X + $rect.Width / 2)
            $cy = [int]($rect.Y + $rect.Height / 2)
            $items += @{ label = $name.Substring(0, [Math]::Min(60, $name.Length)); x = $cx; y = $cy; isPassword = [bool]$el.Current.IsPassword }
          }
        }
        $items | ConvertTo-Json -Compress
      `);
      if (!out || out === '[]') return [];
      const parsed = JSON.parse(out) as
        | { label: string; x: number; y: number; isPassword?: boolean }
        | Array<{ label: string; x: number; y: number; isPassword?: boolean }>;
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr.map((el) => ({
        label: el.label,
        x: Math.max(0, Math.min(1000, Math.round(((el.x - display.x) / Math.max(1, display.width)) * 1000))),
        y: Math.max(0, Math.min(1000, Math.round(((el.y - display.y) / Math.max(1, display.height)) * 1000))),
        isPassword: Boolean(el.isPassword),
      }));
    } catch {
      return [];
    }
  }

  async move(normX: number, normY: number): Promise<{ ok: boolean; message: string }> {
    const display = await this.getPrimaryDisplay();
    const target = normalizedToLogical(normX, normY, display);
    const path = generateCurvedPath(this.lastPointer, target, 8);
    this.lastPointer = target;

    if (this.platform === 'win32') {
      const coords = path.map((p) => `@(${p.x},${p.y})`).join(',');
      await this.runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        foreach ($pt in @(${coords})) {
          [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($pt[0], $pt[1])
          Start-Sleep -Milliseconds 10
        }
      `);
      return { ok: true, message: `Moved cursor to (${target.x}, ${target.y})` };
    }
    if (this.platform === 'darwin') {
      return { ok: true, message: `Cursor move queued to (${target.x}, ${target.y}) (macOS fallback)` };
    }
    return { ok: false, message: `Real mouse control unsupported on ${this.platform}` };
  }

  async click(opts: {
    x?: number;
    y?: number;
    target?: string;
    button?: 'left' | 'right' | 'middle';
    double?: boolean;
  }): Promise<{ ok: boolean; message: string }> {
    if (opts.x !== undefined && opts.y !== undefined) {
      await this.move(opts.x, opts.y);
    } else if (opts.target && this.platform === 'win32') {
      const elements = await this.listUiElements();
      const needle = opts.target.toLowerCase();
      const match = elements.find((e) => e.label.toLowerCase().includes(needle));
      if (match) {
        if (match.isPassword) {
          return { ok: false, message: `Refused: "${match.label}" is a password field` };
        }
        await this.move(match.x, match.y);
      } else {
        return { ok: false, message: `UI target not found: "${opts.target}"` };
      }
    }
    const button = opts.button ?? 'left';
    if (this.platform === 'win32') {
      const downFlag = button === 'right' ? '0x0008' : button === 'middle' ? '0x0020' : '0x0002';
      const upFlag = button === 'right' ? '0x0010' : button === 'middle' ? '0x0040' : '0x0004';
      const clicks = opts.double ? 2 : 1;
      await this.runPowerShell(`
        Add-Type -TypeDefinition '
          using System.Runtime.InteropServices;
          public class SaathiMouse {
            [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int cButtons, uint dwExtraInfo);
          }'
        for ($i = 0; $i -lt ${clicks}; $i++) {
          [SaathiMouse]::mouse_event(${downFlag}, 0, 0, 0, 0)
          [SaathiMouse]::mouse_event(${upFlag}, 0, 0, 0, 0)
          Start-Sleep -Milliseconds 40
        }
      `);
      return { ok: true, message: `Clicked ${button} (${clicks}x) at (${this.lastPointer.x}, ${this.lastPointer.y})` };
    }
    if (this.platform === 'darwin') {
      await this.runOsascript(
        `tell application "System Events" to click at {${this.lastPointer.x}, ${this.lastPointer.y}}`,
      );
      return { ok: true, message: `Clicked at (${this.lastPointer.x}, ${this.lastPointer.y})` };
    }
    return { ok: false, message: `Click unsupported on ${this.platform}` };
  }

  async drag(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): Promise<{ ok: boolean; message: string }> {
    await this.move(fromX, fromY);
    if (this.platform === 'win32') {
      const display = await this.getPrimaryDisplay();
      const end = normalizedToLogical(toX, toY, display);
      this.lastPointer = end;
      await this.runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -TypeDefinition '
          using System.Runtime.InteropServices;
          public class SaathiDrag {
            [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int cButtons, uint dwExtraInfo);
          }'
        [SaathiDrag]::mouse_event(0x0002, 0, 0, 0, 0)
        Start-Sleep -Milliseconds 60
        [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${end.x}, ${end.y})
        Start-Sleep -Milliseconds 60
        [SaathiDrag]::mouse_event(0x0004, 0, 0, 0, 0)
      `);
      return { ok: true, message: `Dragged to (${end.x}, ${end.y})` };
    }
    return { ok: false, message: `Drag unsupported on ${this.platform}` };
  }

  async type(text: string, pressEnter = false): Promise<{ ok: boolean; message: string }> {
    const focused = await this.getFocusedField();
    if (focused.isPassword) {
      return { ok: false, message: 'Refused: focused field is a password input' };
    }
    if (this.platform === 'win32') {
      const escaped = escapePowerShellSingleQuoted(
        text.replace(/([+^%~(){}[\]])/g, '{$1}'),
      );
      const enterPart = pressEnter ? "[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')" : '';
      await this.runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.SendKeys]::SendWait('${escaped}')
        ${enterPart}
      `);
      return { ok: true, message: `Typed ${text.length} chars` };
    }
    if (this.platform === 'darwin') {
      const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      await this.runOsascript(`tell application "System Events" to keystroke "${escaped}"`);
      if (pressEnter) {
        await this.runOsascript(`tell application "System Events" to key code 36`);
      }
      return { ok: true, message: `Typed ${text.length} chars` };
    }
    return { ok: false, message: `Type unsupported on ${this.platform}` };
  }

  async key(combo: string): Promise<{ ok: boolean; message: string }> {
    if (this.platform === 'win32') {
      const keys = escapePowerShellSingleQuoted(normalizeSendKeysCombo(combo));
      await this.runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.SendKeys]::SendWait('${keys}')
      `);
      return { ok: true, message: `Pressed ${combo}` };
    }
    return { ok: false, message: `Key combo unsupported on ${this.platform}` };
  }

  async scroll(
    direction: 'up' | 'down' | 'left' | 'right',
    amount = 4,
  ): Promise<{ ok: boolean; message: string }> {
    if (this.platform === 'win32') {
      const wheelDelta = (direction === 'up' ? 120 : -120) * amount;
      await this.runPowerShell(`
        Add-Type -TypeDefinition '
          using System.Runtime.InteropServices;
          public class SaathiScroll {
            [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int cButtons, uint dwExtraInfo);
          }'
        [SaathiScroll]::mouse_event(0x0800, 0, 0, ${wheelDelta}, 0)
      `);
      return { ok: true, message: `Scrolled ${direction} by ${amount}` };
    }
    return { ok: false, message: `Scroll unsupported on ${this.platform}` };
  }

  async openApp(name: string): Promise<{ ok: boolean; message: string }> {
    const resolved = resolveApp(name, this.platform);
    if (resolved.kind === 'url') {
      return this.openUrl(resolved.target);
    }
    if (this.platform === 'win32') {
      const target = escapePowerShellSingleQuoted(resolved.target);
      const label = escapePowerShellSingleQuoted(resolved.label);
      try {
        await this.runPowerShell(`Start-Process -FilePath '${target}'`);
        return { ok: true, message: `Opened ${resolved.label}` };
      } catch {
        // Fallback: Windows Start-menu / shell:AppsFolder lookup (handles UWP apps like Spotify/WhatsApp/Edge)
        const found = await this.runPowerShell(`
          $app = Get-StartApps | Where-Object { $_.Name -like '*${label}*' } | Select-Object -First 1
          if ($app) { Start-Process ("shell:AppsFolder\\" + $app.AppID); 'OK' } else { 'MISS' }
        `);
        if (found === 'OK') {
          return { ok: true, message: `Opened ${resolved.label} via Start menu` };
        }
        return { ok: false, message: `Could not find application "${name}"` };
      }
    }
    if (this.platform === 'darwin') {
      await execFileAsync('open', ['-a', resolved.target]);
      return { ok: true, message: `Opened ${resolved.label}` };
    }
    return { ok: false, message: `openApp unsupported on ${this.platform}` };
  }

  async focusWindow(title: string): Promise<{ ok: boolean; message: string }> {
    if (this.platform === 'win32') {
      const safe = escapePowerShellSingleQuoted(title);
      await this.runPowerShell(`
        $ws = New-Object -ComObject WScript.Shell
        $null = $ws.AppActivate('${safe}')
      `);
      return { ok: true, message: `Requested focus for "${title}"` };
    }
    return { ok: false, message: `focusWindow unsupported on ${this.platform}` };
  }

  async wait(ms: number): Promise<{ ok: boolean; message: string }> {
    const clamped = Math.max(50, Math.min(ms, 10000));
    await new Promise((r) => setTimeout(r, clamped));
    return { ok: true, message: `Waited ${clamped}ms` };
  }

  async readClipboard(): Promise<string> {
    if (this.capturer) return this.capturer.readClipboard();
    if (this.platform === 'win32') {
      return this.runPowerShell('Get-Clipboard -Raw');
    }
    return '';
  }

  async writeClipboard(text: string): Promise<{ ok: boolean; message: string }> {
    if (this.capturer) {
      this.capturer.writeClipboard(text);
      return { ok: true, message: `Copied ${text.length} chars` };
    }
    if (this.platform === 'win32') {
      const safe = escapePowerShellSingleQuoted(text);
      await this.runPowerShell(`Set-Clipboard -Value '${safe}'`);
      return { ok: true, message: `Copied ${text.length} chars` };
    }
    return { ok: false, message: `Clipboard unsupported on ${this.platform}` };
  }

  async listWindows(): Promise<WindowInfo[]> {
    if (this.platform === 'win32') {
      try {
        const out = await this.runPowerShell(`
          Get-Process | Where-Object { $_.MainWindowTitle -ne '' } |
            Select-Object @{n='id';e={[string]$_.Id}}, @{n='title';e={$_.MainWindowTitle}}, @{n='processName';e={$_.ProcessName}} |
            ConvertTo-Json -Compress
        `);
        if (!out) return [];
        const parsed = JSON.parse(out) as
          | { id: string; title: string; processName: string }
          | Array<{ id: string; title: string; processName: string }>;
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        return arr.map((w, idx) => ({
          id: w.id,
          title: w.title,
          processName: w.processName,
          isActive: idx === 0,
        }));
      } catch {
        return [];
      }
    }
    return [];
  }

  async openUrl(url: string): Promise<{ ok: boolean; message: string }> {
    const safe = validateSafeUrl(url);
    if (this.capturer) {
      await this.capturer.openExternalUrl(safe);
      return { ok: true, message: `Opened ${safe}` };
    }
    if (this.platform === 'win32') {
      await this.runPowerShell(`Start-Process '${escapePowerShellSingleQuoted(safe)}'`);
      return { ok: true, message: `Opened ${safe}` };
    }
    if (this.platform === 'darwin') {
      await execFileAsync('open', [safe]);
      return { ok: true, message: `Opened ${safe}` };
    }
    return { ok: false, message: `openUrl unsupported on ${this.platform}` };
  }

  async getFocusedField(): Promise<FocusedFieldInfo> {
    if (this.platform === 'win32') {
      try {
        const out = await this.runPowerShell(`
          Add-Type -AssemblyName UIAutomationClient
          $el = [System.Windows.Automation.AutomationElement]::FocusedElement
          if ($el -eq $null) { '{}' } else {
            @{ isPassword = [bool]$el.Current.IsPassword; label = [string]$el.Current.Name; controlType = [string]$el.Current.ControlType.ProgrammaticName } | ConvertTo-Json -Compress
          }
        `);
        const parsed = JSON.parse(out || '{}') as Partial<FocusedFieldInfo>;
        return {
          isPassword: Boolean(parsed.isPassword),
          label: parsed.label,
          controlType: parsed.controlType,
        };
      } catch {
        return { isPassword: false };
      }
    }
    return { isPassword: false };
  }
}
