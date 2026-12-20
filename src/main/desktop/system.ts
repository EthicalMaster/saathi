import os from 'node:os';
import path from 'node:path';

export const MS_SETTINGS_PAGES: Record<string, string> = {
  settings: 'ms-settings:',
  wifi: 'ms-settings:network-wifi',
  'wi-fi': 'ms-settings:network-wifi',
  network: 'ms-settings:network-status',
  bluetooth: 'ms-settings:bluetooth',
  display: 'ms-settings:display',
  sound: 'ms-settings:sound',
  audio: 'ms-settings:sound',
  volume: 'ms-settings:sound',
  battery: 'ms-settings:batterysaver',
  power: 'ms-settings:powersleep',
  apps: 'ms-settings:appsfeatures',
  notifications: 'ms-settings:notifications',
  privacy: 'ms-settings:privacy',
  update: 'ms-settings:windowsupdate',
  'windows update': 'ms-settings:windowsupdate',
  personalization: 'ms-settings:personalization',
  wallpaper: 'ms-settings:personalization-background',
  defaultapps: 'ms-settings:defaultapps',
  'default apps': 'ms-settings:defaultapps',
  storage: 'ms-settings:storagesense',
  datetime: 'ms-settings:dateandtime',
  accessibility: 'ms-settings:easeofaccess',
  microphone: 'ms-settings:privacy-microphone',
};

export function resolveSettingsUri(page: string): string {
  const key = page.trim().toLowerCase();
  const uri = MS_SETTINGS_PAGES[key];
  if (!uri) {
    throw new Error(
      `Unsupported settings page "${page}". Allowed: ${Object.keys(MS_SETTINGS_PAGES).slice(0, 14).join(', ')}`,
    );
  }
  return uri;
}

export function resolveKnownFolder(target: string, homeDir: string = os.homedir()): string {
  const key = target.trim().toLowerCase();
  const map: Record<string, string> = {
    home: homeDir,
    downloads: path.join(homeDir, 'Downloads'),
    download: path.join(homeDir, 'Downloads'),
    documents: path.join(homeDir, 'Documents'),
    document: path.join(homeDir, 'Documents'),
    docs: path.join(homeDir, 'Documents'),
    desktop: path.join(homeDir, 'Desktop'),
    pictures: path.join(homeDir, 'Pictures'),
    photos: path.join(homeDir, 'Pictures'),
    music: path.join(homeDir, 'Music'),
    videos: path.join(homeDir, 'Videos'),
  };
  return map[key] ?? target.trim();
}

export interface ActiveTimer {
  id: string;
  label: string;
  durationSec: number;
  endsAt: string;
}

export class TimerManager {
  private readonly timers = new Map<
    string,
    { meta: ActiveTimer; handle: ReturnType<typeof setTimeout> }
  >();
  private seq = 0;

  constructor(private readonly onComplete?: (timer: ActiveTimer) => void) {}

  schedule(durationSec: number, label?: string): ActiveTimer {
    const clampedSec = Math.max(1, Math.min(Math.round(durationSec), 86400));
    const id = `tmr_${++this.seq}`;
    const meta: ActiveTimer = {
      id,
      label: label?.trim() || `Timer (${clampedSec}s)`,
      durationSec: clampedSec,
      endsAt: new Date(Date.now() + clampedSec * 1000).toISOString(),
    };
    const handle = setTimeout(() => {
      this.timers.delete(id);
      this.onComplete?.(meta);
    }, clampedSec * 1000);
    if (typeof handle.unref === 'function') handle.unref();
    this.timers.set(id, { meta, handle });
    return meta;
  }

  cancel(id: string): boolean {
    const entry = this.timers.get(id);
    if (!entry) return false;
    clearTimeout(entry.handle);
    this.timers.delete(id);
    return true;
  }

  cancelAll(): void {
    for (const entry of this.timers.values()) {
      clearTimeout(entry.handle);
    }
    this.timers.clear();
  }

  list(): ActiveTimer[] {
    return [...this.timers.values()].map((e) => e.meta);
  }
}

export const defaultTimerManager = new TimerManager();
