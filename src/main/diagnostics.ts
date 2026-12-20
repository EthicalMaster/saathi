import os from 'node:os';
import { BRAND } from '../shared/brand';
import type { AgentStepLogEntry, AttemptLogEntry } from '../shared/types';
import { redactValue } from './logging/logger';

export interface DisplaySummary {
  width: number;
  height: number;
  scaleFactor: number;
  x: number;
  y: number;
}

export interface DiagnosticsInput {
  appVersion: string;
  driverMode: 'Real' | 'Mock';
  safetyMode: string;
  allowMockProvider: boolean;
  displays: DisplaySummary[];
  attempts: AttemptLogEntry[];
  lastSteps: AgentStepLogEntry[];
}

export function buildRedactedDiagnostics(input: DiagnosticsInput): string {
  const payload = {
    generatedAt: new Date().toISOString(),
    app: {
      name: BRAND.name,
      version: input.appVersion,
      driverMode: input.driverMode,
      safetyMode: input.safetyMode,
      allowMockProvider: input.allowMockProvider,
    },
    system: {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      nodeVersion: process.versions.node,
      electronVersion: process.versions.electron ?? 'none',
      displays: input.displays,
    },
    providerAttempts: input.attempts.slice(-50),
    lastAgentSteps: input.lastSteps.slice(0, 20),
  };

  return JSON.stringify(redactValue(payload), null, 2);
}
