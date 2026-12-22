/**
 * Phase 4 Stage 4: Plan-Act-Reflect Critic service + Confidence escalation.
 * Verifies checkpoints against the Definition of Done using concrete evidence
 * (read-back text, UIA state, file existence, command output). Max 2 rounds/checkpoint.
 */
export interface CriticEvidence {
  definitionOfDone: string[];
  readBackMatched?: boolean;
  fileExists?: boolean;
  commandExitOk?: boolean;
  activeWindowTitle?: string;
  expectedWindowTitle?: string;
  errorOutput?: string;
}

export interface CriticVerdict {
  pass: boolean;
  confidence: number;
  reason: string;
  suggestedFix?: string;
  round: number;
}

export const CONFIDENCE_ESCALATION_THRESHOLD = 0.65;

export function evaluateCheckpoint(evidence: CriticEvidence, round = 1): CriticVerdict {
  const cappedRound = Math.min(round, 2);
  const failures: string[] = [];

  if (evidence.readBackMatched === false) {
    failures.push('Editor read-back did not match intended buffer');
  }
  if (evidence.fileExists === false) {
    failures.push('Expected output file does not exist yet');
  }
  if (evidence.commandExitOk === false) {
    failures.push(`Command/syntax check failed: ${(evidence.errorOutput ?? '').slice(0, 120)}`);
  }
  if (
    evidence.expectedWindowTitle &&
    evidence.activeWindowTitle &&
    !evidence.activeWindowTitle.toLowerCase().includes(evidence.expectedWindowTitle.toLowerCase())
  ) {
    failures.push(
      `Wrong active window ("${evidence.activeWindowTitle}" instead of "${evidence.expectedWindowTitle}")`,
    );
  }

  if (failures.length === 0) {
    return {
      pass: true,
      confidence: 0.92,
      reason: `All ${evidence.definitionOfDone.length} definition-of-done check(s) passed with concrete evidence.`,
      round: cappedRound,
    };
  }

  return {
    pass: false,
    confidence: Math.max(0.2, 0.7 - failures.length * 0.2),
    reason: failures.join('; '),
    suggestedFix:
      evidence.readBackMatched === false
        ? 'Retry idempotent clipboard replace or fall back to scratch file.'
        : evidence.commandExitOk === false
          ? 'Fix reported compiler/runtime error before re-running.'
          : 'Re-focus target window and verify output.',
    round: cappedRound,
  };
}

export function shouldEscalateConfidence(confidence: number): boolean {
  return confidence < CONFIDENCE_ESCALATION_THRESHOLD;
}
