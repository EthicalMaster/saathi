import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { classifyRisk } from '../../src/main/agent/risk';
import { MockDesktopDriver } from '../../src/main/desktop/mockDriver';
import {
  resolveKnownFolder,
  resolveSettingsUri,
  TimerManager,
} from '../../src/main/desktop/system';
import { SafetyConfigSchema } from '../../src/shared/schemas';

describe('System controls', () => {
  it('resolves allowed ms-settings URIs and rejects unknown pages', () => {
    expect(resolveSettingsUri('wifi')).toBe('ms-settings:network-wifi');
    expect(resolveSettingsUri('bluetooth')).toBe('ms-settings:bluetooth');
    expect(resolveSettingsUri('display')).toBe('ms-settings:display');
    expect(resolveSettingsUri('sound')).toBe('ms-settings:sound');
    expect(() => resolveSettingsUri('malicious-scheme')).toThrow(/Unsupported settings page/i);
  });

  it('resolves known user folders cleanly', () => {
    const home = os.homedir();
    expect(resolveKnownFolder('downloads', home)).toBe(path.join(home, 'Downloads'));
    expect(resolveKnownFolder('documents', home)).toBe(path.join(home, 'Documents'));
    expect(resolveKnownFolder('desktop', home)).toBe(path.join(home, 'Desktop'));
  });

  it('executes volume, media, brightness, settings, folders, lock, and sleep on MockDesktopDriver', async () => {
    const d = new MockDesktopDriver();
    expect((await d.volumeUp(3)).ok).toBe(true);
    expect((await d.volumeDown(2)).ok).toBe(true);
    expect((await d.volumeSet(80)).message).toContain('80%');
    expect((await d.volumeMute()).message).toContain('muted');
    expect((await d.mediaControl('play_pause')).ok).toBe(true);
    expect((await d.mediaControl('next')).ok).toBe(true);
    expect((await d.brightnessSet(60)).message).toContain('60%');
    expect((await d.openSettings('wifi')).ok).toBe(true);
    expect((await d.openFolder('downloads')).ok).toBe(true);
    expect((await d.lockScreen()).ok).toBe(true);
    expect((await d.sleepPc()).ok).toBe(true);
  });

  it('gates lock_screen and sleep_pc behind confirmation in ask-for-risky mode', () => {
    const safety = SafetyConfigSchema.parse({ mode: 'ask-for-risky' });
    expect(classifyRisk({ name: 'sleep_pc', args: {} }, safety).requiresConfirmation).toBe(true);
    expect(classifyRisk({ name: 'lock_screen', args: {} }, safety).requiresConfirmation).toBe(true);
  });

  it('TimerManager schedules, lists, cancels, and fires callbacks', () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const mgr = new TimerManager(onDone);
    const t = mgr.schedule(5, 'Tea');
    expect(mgr.list()).toHaveLength(1);
    expect(t.label).toBe('Tea');
    vi.advanceTimersByTime(5000);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(mgr.list()).toHaveLength(0);

    const t2 = mgr.schedule(10, 'Cancel me');
    expect(mgr.cancel(t2.id)).toBe(true);
    expect(mgr.list()).toHaveLength(0);
    vi.useRealTimers();
  });
});
