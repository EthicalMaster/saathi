import crypto from 'node:crypto';

export interface DownscaleSize {
  width: number;
  height: number;
  scaled: boolean;
}

/**
 * Compute target screenshot dimensions capped at `maxEdge` longest side.
 */
export function computeDownscaledSize(
  width: number,
  height: number,
  maxEdge = 1280,
): DownscaleSize {
  if (width <= 0 || height <= 0) {
    return { width: 1, height: 1, scaled: false };
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width: Math.round(width), height: Math.round(height), scaled: false };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
    scaled: true,
  };
}

/**
 * Produce a fast deterministic hash of a screenshot buffer/string for screen-change verification.
 */
export function computeScreenHash(base64OrState: string): string {
  return crypto.createHash('sha256').update(base64OrState).digest('hex').slice(0, 16);
}

export function didScreenChange(beforeHash: string, afterHash: string): boolean {
  return beforeHash !== afterHash;
}
