/**
 * Pure Word Error Rate (WER) & widget/density invariant helpers (Phase 5 Stage 0).
 */

export function normalizeForWer(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Levenshtein word-level edit distance divided by reference word count.
 */
export function computeWer(reference: string, hypothesis: string): {
  wer: number;
  edits: number;
  refWords: number;
} {
  const ref = normalizeForWer(reference);
  const hyp = normalizeForWer(hypothesis);
  if (ref.length === 0) {
    return { wer: hyp.length === 0 ? 0 : 1, edits: hyp.length, refWords: 0 };
  }
  const m = ref.length;
  const n = hyp.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
    }
  }
  const edits = dp[m]![n]!;
  return { wer: Number((edits / m).toFixed(4)), edits, refWords: m };
}

export interface BoundsSnapshot {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  workArea: { x: number; y: number; width: number; height: number };
}

/**
 * Verify widget invariants after drag/snap sequences:
 * - width & height in DIP never drift from fixed constants
 * - widget remains strictly inside its display workArea
 */
export function checkWidgetBoundsInvariant(
  snapshots: BoundsSnapshot[],
  expectedWidth: number,
  expectedHeight: number,
  toleranceDip = 1,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  for (let i = 0; i < snapshots.length; i++) {
    const s = snapshots[i]!;
    if (Math.abs(s.width - expectedWidth) > toleranceDip || Math.abs(s.height - expectedHeight) > toleranceDip) {
      errors.push(`step ${i}: DIP size drifted to ${s.width}x${s.height} (expected ${expectedWidth}x${expectedHeight})`);
    }
    const wa = s.workArea;
    if (s.x < wa.x - toleranceDip || s.y < wa.y - toleranceDip) {
      errors.push(`step ${i}: left/top clipped outside workArea (${s.x},${s.y}) < (${wa.x},${wa.y})`);
    }
    if (s.x + s.width > wa.x + wa.width + toleranceDip || s.y + s.height > wa.y + wa.height + toleranceDip) {
      errors.push(`step ${i}: right/bottom clipped outside workArea`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface DensityAuditInput {
  simpleNavCount: number;
  simpleNavUnlabeledCount: number;
  homeAboveFoldCards: number;
  baseFontPx: number;
  minFontPx: number;
  smallInteractiveTargets: string[];
  horizontalOverflow: boolean;
  homeVerticalOverflow: boolean;
}

export function evaluateDensityRules(input: DensityAuditInput): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  if (input.simpleNavCount > 6) {
    violations.push(`Simple-mode nav has ${input.simpleNavCount} items (max 6)`);
  }
  if (input.simpleNavUnlabeledCount > 0) {
    violations.push(`${input.simpleNavUnlabeledCount} Simple-mode nav items missing visible labels`);
  }
  if (input.homeAboveFoldCards > 3) {
    violations.push(`Home shows ${input.homeAboveFoldCards} cards above the fold (max 3)`);
  }
  if (input.baseFontPx < 14) {
    violations.push(`Base font is ${input.baseFontPx}px (min 14px)`);
  }
  if (input.minFontPx < 12) {
    violations.push(`Found text smaller than 12px (${input.minFontPx}px)`);
  }
  if (input.smallInteractiveTargets.length > 0) {
    violations.push(`Click targets <32px: ${input.smallInteractiveTargets.join(', ')}`);
  }
  if (input.horizontalOverflow) {
    violations.push('Horizontal overflow detected');
  }
  if (input.homeVerticalOverflow) {
    violations.push('Home overflows 1100x720 vertically');
  }
  return { ok: violations.length === 0, violations };
}
