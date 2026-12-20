import type { WakeMode, WakeStatus } from '../../../shared/types';

export interface WakeEngine {
  readonly mode: WakeMode;
  isAvailable(): Promise<{ ok: boolean; reason?: string }>;
  start(onWake: (phrase?: string) => void): Promise<void>;
  stop(): Promise<void>;
}

export type { WakeMode, WakeStatus };
