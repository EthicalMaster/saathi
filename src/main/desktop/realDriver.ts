import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { RunningAppInfo, WindowInfo } from '../../shared/types';
import { resolveApp, resolveCloseTargets, validateSafeUrl } from './apps';
import { shouldUsePaste } from '../coder/bufferWriter';
import {
  generateCurvedPath,
  normalizedToLogical,
  type ActionResult,
  type DesktopDriver,
  type DisplayBounds,
  type FocusedFieldInfo,
  type Point,
  type ScreenshotResult,
} from './driver';
import { resolveKnownFolder, resolveSettingsUri } from './system';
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

export function buildPowerShellWriteClipboardScript(text: string): string {
  if (!text) {
    return 'Set-Clipboard -Value $null';
  }
  const b64 = Buffer.from(text, 'utf8').toString('base64');
  return `$t=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')); Set-Clipboard -Value $t`;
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
    // Stage 2.1: Never type multi-line, long (>80 chars), non-ASCII, or indented text via keystrokes.
    if (shouldUsePaste(text)) {
      const savedClipboard = await this.readClipboard().catch(() => '');
      try {
        await this.writeClipboard(text);
        await this.key('Ctrl+v');
        if (pressEnter) {
          await this.key('Enter');
        }
        return { ok: true, message: `Pasted ${text.length} chars via clipboard` };
      } finally {
        await this.writeClipboard(savedClipboard).catch(() => undefined);
      }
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

  async focusWindow(title: string): Promise<ActionResult> {
    if (this.platform === 'win32') {
      const safe = escapePowerShellSingleQuoted(title);
      const out = await this.runPowerShell(`
        Add-Type -TypeDefinition '
          using System;
          using System.Runtime.InteropServices;
          public class SaathiFocus {
            [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
            [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
            [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
          }'
        $p = Get-Process | Where-Object { $_.MainWindowTitle -like '*${safe}*' -and $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
        if ($p) {
          if ([SaathiFocus]::IsIconic($p.MainWindowHandle)) { [void][SaathiFocus]::ShowWindow($p.MainWindowHandle, 9) }
          [void][SaathiFocus]::SetForegroundWindow($p.MainWindowHandle)
          "OK:" + $p.MainWindowTitle
        } else {
          $ws = New-Object -ComObject WScript.Shell
          if ($ws.AppActivate('${safe}')) { "OK:${safe}" } else { "MISS" }
        }
      `);
      if (out.startsWith('OK:')) {
        return { ok: true, message: `Focused "${out.slice(3)}"` };
      }
      return { ok: false, message: `Window not found: "${title}"` };
    }
    return { ok: false, message: `focusWindow unsupported on ${this.platform}` };
  }

  private async postWmCloseByQuery(
    procNames: string[],
    titleHints: string[],
  ): Promise<ActionResult> {
    if (this.platform !== 'win32') {
      return { ok: false, message: `close unsupported on ${this.platform}` };
    }
    const procsJson = escapePowerShellSingleQuoted(JSON.stringify(procNames));
    const hintsJson = escapePowerShellSingleQuoted(JSON.stringify(titleHints));
    const out = await this.runPowerShell(`
      Add-Type -TypeDefinition '
        using System;
        using System.Runtime.InteropServices;
        public class SaathiClose {
          [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
          [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        }'
      $procs = '${procsJson}' | ConvertFrom-Json
      $hints = '${hintsJson}' | ConvertFrom-Json
      $targets = @(Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle -ne '' } | Where-Object {
        $pn = $_.ProcessName.ToLower()
        $ti = $_.MainWindowTitle.ToLower()
        $hintMatch = ($hints | Where-Object { $_ -ne '' -and $ti.Contains($_.ToLower()) }).Count -gt 0
        $procMatch = ($procs | Where-Object { $_ -ne '' -and $pn -eq $_.ToLower() }).Count -gt 0
        $hintMatch -or ($procMatch -and $hints.Count -eq 0) -or ($procMatch -and $pn -notin @('msedge','chrome','firefox','brave'))
      })
      if ($targets.Count -eq 0) {
        'NONE'
        exit 0
      }
      $closedTitles = @()
      foreach ($t in $targets) {
        $closedTitles += $t.MainWindowTitle
        [void][SaathiClose]::PostMessage($t.MainWindowHandle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
      }
      Start-Sleep -Milliseconds 650
      $stillOpen = @($targets | Where-Object {
        $p = Get-Process -Id $_.Id -ErrorAction SilentlyContinue
        $null -ne $p -and $p.MainWindowHandle -ne [IntPtr]::Zero
      })
      if ($stillOpen.Count -gt 0) {
        'UNSAVED:' + ($stillOpen[0].MainWindowTitle)
      } else {
        'CLOSED:' + ($closedTitles -join '; ')
      }
    `);
    if (out === 'NONE') {
      return { ok: false, message: 'No matching open window found to close.' };
    }
    if (out.startsWith('UNSAVED:')) {
      const winTitle = out.slice('UNSAVED:'.length);
      return {
        ok: false,
        needsUserConfirmation: true,
        message: `Window "${winTitle}" is still open after graceful WM_CLOSE (possible unsaved-changes dialog). Stopped — please check and save or confirm force close.`,
      };
    }
    return { ok: true, message: `Closed gracefully: ${out.slice('CLOSED:'.length)}` };
  }

  async closeWindow(title?: string): Promise<ActionResult> {
    if (this.platform === 'win32') {
      if (title && title.trim()) {
        return this.postWmCloseByQuery([], [title.trim()]);
      }
      const out = await this.runPowerShell(`
        Add-Type -TypeDefinition '
          using System;
          using System.Text;
          using System.Runtime.InteropServices;
          public class SaathiCloseActive {
            [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
            [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
            [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
            [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
          }'
        $hwnd = [SaathiCloseActive]::GetForegroundWindow()
        if ($hwnd -eq [IntPtr]::Zero) { 'NONE'; exit 0 }
        $sb = New-Object System.Text.StringBuilder 256
        [void][SaathiCloseActive]::GetWindowText($hwnd, $sb, 256)
        $title = $sb.ToString()
        [void][SaathiCloseActive]::PostMessage($hwnd, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
        Start-Sleep -Milliseconds 650
        if ([SaathiCloseActive]::IsWindow($hwnd)) {
          'UNSAVED:' + $title
        } else {
          'CLOSED:' + $title
        }
      `);
      if (out === 'NONE') return { ok: false, message: 'No active window to close.' };
      if (out.startsWith('UNSAVED:')) {
        return {
          ok: false,
          needsUserConfirmation: true,
          message: `Active window "${out.slice(8)}" did not close on WM_CLOSE (possible unsaved-changes dialog). Stopped — please save or confirm before closing.`,
        };
      }
      return { ok: true, message: `Closed active window "${out.slice(7)}" gracefully.` };
    }
    if (this.platform === 'darwin') {
      await this.runOsascript('tell application "System Events" to keystroke "w" using command down');
      return { ok: true, message: 'Sent close window command (macOS)' };
    }
    return { ok: false, message: `closeWindow unsupported on ${this.platform}` };
  }

  async closeApp(name: string): Promise<ActionResult> {
    if (this.platform === 'win32') {
      const { processNames, titleHints } = resolveCloseTargets(name);
      return this.postWmCloseByQuery(processNames, titleHints);
    }
    if (this.platform === 'darwin') {
      const resolved = resolveApp(name, 'darwin');
      await this.runOsascript(`tell application "${resolved.target}" to quit`);
      return { ok: true, message: `Quit ${resolved.label}` };
    }
    return { ok: false, message: `closeApp unsupported on ${this.platform}` };
  }

  async forceClose(name: string): Promise<ActionResult> {
    if (this.platform === 'win32') {
      const { processNames } = resolveCloseTargets(name);
      const procsJson = escapePowerShellSingleQuoted(JSON.stringify(processNames));
      const out = await this.runPowerShell(`
        $procs = '${procsJson}' | ConvertFrom-Json
        $killed = @()
        foreach ($pn in $procs) {
          $found = Get-Process -Name $pn -ErrorAction SilentlyContinue
          if ($found) {
            Stop-Process -Name $pn -Force -ErrorAction SilentlyContinue
            $killed += $pn
          }
        }
        if ($killed.Count -eq 0) { 'NONE' } else { 'KILLED:' + ($killed -join ', ') }
      `);
      if (out === 'NONE') return { ok: false, message: `No running process matched "${name}"` };
      return { ok: true, message: `Force closed: ${out.slice(7)}` };
    }
    return { ok: false, message: `forceClose unsupported on ${this.platform}` };
  }

  private async setWindowShowState(cmdShow: number, label: string, title?: string): Promise<ActionResult> {
    if (this.platform !== 'win32') {
      return { ok: false, message: `${label} unsupported on ${this.platform}` };
    }
    const safe = escapePowerShellSingleQuoted(title ?? '');
    const out = await this.runPowerShell(`
      Add-Type -TypeDefinition '
        using System;
        using System.Runtime.InteropServices;
        public class SaathiWinState {
          [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        }'
      $hwnd = [IntPtr]::Zero
      if ('${safe}' -ne '') {
        $p = Get-Process | Where-Object { $_.MainWindowTitle -like '*${safe}*' -and $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
        if ($p) { $hwnd = $p.MainWindowHandle }
      } else {
        $hwnd = [SaathiWinState]::GetForegroundWindow()
      }
      if ($hwnd -eq [IntPtr]::Zero) { 'NONE' } else { [void][SaathiWinState]::ShowWindow($hwnd, ${cmdShow}); 'OK' }
    `);
    return out === 'OK'
      ? { ok: true, message: `${label}${title ? ` "${title}"` : ' active window'}` }
      : { ok: false, message: `Window not found for ${label}` };
  }

  async minimizeWindow(title?: string): Promise<ActionResult> {
    return this.setWindowShowState(6, 'Minimized', title);
  }

  async maximizeWindow(title?: string): Promise<ActionResult> {
    return this.setWindowShowState(3, 'Maximized', title);
  }

  async restoreWindow(title?: string): Promise<ActionResult> {
    return this.setWindowShowState(9, 'Restored', title);
  }

  async snapWindow(side: 'left' | 'right', title?: string): Promise<ActionResult> {
    if (this.platform !== 'win32') {
      return { ok: false, message: `snapWindow unsupported on ${this.platform}` };
    }
    if (title) {
      await this.focusWindow(title);
      await this.wait(120);
    }
    const vk = side === 'left' ? '0x25' : '0x27';
    await this.runPowerShell(`
      Add-Type -TypeDefinition '
        using System.Runtime.InteropServices;
        public class SaathiKeys {
          [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, uint dwExtraInfo);
        }'
      [SaathiKeys]::keybd_event(0x5B, 0, 0, 0)
      [SaathiKeys]::keybd_event(${vk}, 0, 0, 0)
      Start-Sleep -Milliseconds 40
      [SaathiKeys]::keybd_event(${vk}, 0, 2, 0)
      [SaathiKeys]::keybd_event(0x5B, 0, 2, 0)
    `);
    return { ok: true, message: `Snapped ${title ? `"${title}"` : 'active window'} to ${side}` };
  }

  async showDesktop(): Promise<ActionResult> {
    if (this.platform !== 'win32') {
      return { ok: false, message: `showDesktop unsupported on ${this.platform}` };
    }
    await this.runPowerShell(`(New-Object -ComObject Shell.Application).ToggleDesktop()`);
    return { ok: true, message: 'Toggled desktop (Show Desktop)' };
  }

  async switchWindow(direction: 'next' | 'prev' = 'next', title?: string): Promise<ActionResult> {
    if (title) return this.focusWindow(title);
    if (this.platform !== 'win32') {
      return { ok: false, message: `switchWindow unsupported on ${this.platform}` };
    }
    const combo = direction === 'prev' ? '%+{TAB}' : '%{TAB}';
    await this.runPowerShell(`
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.SendKeys]::SendWait('${combo}')
    `);
    return { ok: true, message: `Switched window (${direction})` };
  }

  async listRunningApps(): Promise<RunningAppInfo[]> {
    const windows = await this.listWindows();
    const grouped = new Map<string, string[]>();
    for (const w of windows) {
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
    const clamped = Math.max(50, Math.min(ms, 10000));
    await new Promise((r) => setTimeout(r, clamped));
    return { ok: true, message: `Waited ${clamped}ms` };
  }

  async readClipboard(): Promise<string> {
    if (this.capturer) return this.capturer.readClipboard();
    if (this.platform === 'win32') {
      return this.runPowerShell('try { $v = Get-Clipboard -Raw -ErrorAction SilentlyContinue; if ($null -eq $v) { "" } else { [string]$v } } catch { "" }').catch(
        () => '',
      );
    }
    return '';
  }

  async writeClipboard(text: string): Promise<{ ok: boolean; message: string }> {
    if (this.capturer) {
      this.capturer.writeClipboard(text);
      return { ok: true, message: `Copied ${text.length} chars` };
    }
    if (this.platform === 'win32') {
      await this.runPowerShell(buildPowerShellWriteClipboardScript(text));
      return { ok: true, message: `Copied ${text.length} chars` };
    }
    return { ok: false, message: `Clipboard unsupported on ${this.platform}` };
  }

  async listWindows(): Promise<WindowInfo[]> {
    if (this.platform === 'win32') {
      try {
        const out = await this.runPowerShell(`
          Add-Type -TypeDefinition '
            using System;
            using System.Runtime.InteropServices;
            public class SaathiWinInfo {
              [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
              [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
              [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
            }'
          $fg = [SaathiWinInfo]::GetForegroundWindow()
          Get-Process | Where-Object { $_.MainWindowTitle -ne '' -and $_.MainWindowHandle -ne [IntPtr]::Zero } |
            Select-Object @{n='id';e={[string]$_.Id}}, @{n='title';e={$_.MainWindowTitle}}, @{n='processName';e={$_.ProcessName}}, @{n='hwnd';e={[string]$_.MainWindowHandle}}, @{n='isActive';e={$_.MainWindowHandle -eq $fg}}, @{n='state';e={ if ([SaathiWinInfo]::IsIconic($_.MainWindowHandle)) { 'minimized' } elseif ([SaathiWinInfo]::IsZoomed($_.MainWindowHandle)) { 'maximized' } else { 'normal' } }} |
            ConvertTo-Json -Compress
        `);
        if (!out) return [];
        const parsed = JSON.parse(out) as
          | WindowInfo
          | WindowInfo[];
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        return arr;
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

  private async tapVirtualKey(vkHex: string, repeats = 1): Promise<void> {
    const count = Math.max(1, Math.min(repeats, 50));
    await this.runPowerShell(`
      Add-Type -TypeDefinition '
        using System.Runtime.InteropServices;
        public class SaathiVk {
          [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, uint dwExtraInfo);
        }'
      for ($i = 0; $i -lt ${count}; $i++) {
        [SaathiVk]::keybd_event(${vkHex}, 0, 0, 0)
        Start-Sleep -Milliseconds 15
        [SaathiVk]::keybd_event(${vkHex}, 0, 2, 0)
        Start-Sleep -Milliseconds 15
      }
    `);
  }

  async volumeUp(steps = 3): Promise<ActionResult> {
    if (this.platform !== 'win32') return { ok: false, message: `volumeUp unsupported on ${this.platform}` };
    await this.tapVirtualKey('0xAF', steps);
    return { ok: true, message: `Volume up (${steps} step(s))` };
  }

  async volumeDown(steps = 3): Promise<ActionResult> {
    if (this.platform !== 'win32') return { ok: false, message: `volumeDown unsupported on ${this.platform}` };
    await this.tapVirtualKey('0xAE', steps);
    return { ok: true, message: `Volume down (${steps} step(s))` };
  }

  async volumeSet(level: number): Promise<ActionResult> {
    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    if (this.platform !== 'win32') return { ok: false, message: `volumeSet unsupported on ${this.platform}` };
    // Reset to 0 using 50 Volume Down presses (2% per press on Windows), then step up
    await this.tapVirtualKey('0xAE', 50);
    const upSteps = Math.round(clamped / 2);
    if (upSteps > 0) await this.tapVirtualKey('0xAF', upSteps);
    return { ok: true, message: `Volume set to ~${clamped}%` };
  }

  async volumeMute(): Promise<ActionResult> {
    if (this.platform !== 'win32') return { ok: false, message: `volumeMute unsupported on ${this.platform}` };
    await this.tapVirtualKey('0xAD', 1);
    return { ok: true, message: 'Toggled audio mute' };
  }

  async mediaControl(action: 'play_pause' | 'next' | 'prev' | 'stop'): Promise<ActionResult> {
    if (this.platform !== 'win32') return { ok: false, message: `mediaControl unsupported on ${this.platform}` };
    const map: Record<typeof action, string> = {
      play_pause: '0xB3',
      next: '0xB0',
      prev: '0xB1',
      stop: '0xB2',
    };
    await this.tapVirtualKey(map[action], 1);
    return { ok: true, message: `Media ${action}` };
  }

  async brightnessSet(level: number): Promise<ActionResult> {
    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    if (this.platform !== 'win32') return { ok: false, message: `brightnessSet unsupported on ${this.platform}` };
    try {
      const out = await this.runPowerShell(`
        $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
        if ($m) { $m | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = ${clamped} } | Out-Null; 'OK' } else { 'UNSUPPORTED' }
      `);
      if (out === 'OK') return { ok: true, message: `Brightness set to ${clamped}%` };
      return { ok: false, message: 'Display does not support WMI brightness control.' };
    } catch {
      return { ok: false, message: 'Brightness control not supported on this monitor.' };
    }
  }

  async openSettings(page: string): Promise<ActionResult> {
    const uri = resolveSettingsUri(page);
    if (this.platform !== 'win32') return { ok: false, message: `openSettings unsupported on ${this.platform}` };
    await this.runPowerShell(`Start-Process '${escapePowerShellSingleQuoted(uri)}'`);
    return { ok: true, message: `Opened Windows Settings (${uri})` };
  }

  async openFolder(target: string): Promise<ActionResult> {
    const resolved = resolveKnownFolder(target);
    if (this.platform === 'win32') {
      await this.runPowerShell(`Start-Process explorer.exe -ArgumentList '${escapePowerShellSingleQuoted(resolved)}'`);
      return { ok: true, message: `Opened folder "${resolved}"` };
    }
    if (this.platform === 'darwin') {
      await execFileAsync('open', [resolved]);
      return { ok: true, message: `Opened folder "${resolved}"` };
    }
    return { ok: false, message: `openFolder unsupported on ${this.platform}` };
  }

  async lockScreen(): Promise<ActionResult> {
    if (this.platform !== 'win32') return { ok: false, message: `lockScreen unsupported on ${this.platform}` };
    await execFileAsync('rundll32.exe', ['user32.dll,LockWorkStation']);
    return { ok: true, message: 'Locked workstation' };
  }

  async sleepPc(): Promise<ActionResult> {
    if (this.platform !== 'win32') return { ok: false, message: `sleepPc unsupported on ${this.platform}` };
    await this.runPowerShell(
      `Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)`,
    );
    return { ok: true, message: 'Suspended PC (sleep)' };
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
