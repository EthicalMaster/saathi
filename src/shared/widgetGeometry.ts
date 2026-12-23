/**
 * Fixed DIP geometry constants for the Saathi floating widget (Phase 5 Stage 1.1).
 * NEVER read back `getSize()` on Windows transparent frameless windows — always
 * pass these exact integer DIP dimensions to `setBounds`.
 */
export const WIDGET_GEOMETRY = {
  orb: { width: 48, height: 48 },
  bar: { width: 380, height: 56 },
  drawer: { width: 380, maxHeight: 220 },
  edgeMargin: 12,
} as const;

export function clampWidgetBounds(
  x: number,
  y: number,
  width: number,
  height: number,
  workArea: { x: number; y: number; width: number; height: number },
  margin = 0,
): { x: number; y: number; width: number; height: number } {
  const minX = workArea.x + margin;
  const maxX = Math.max(minX, workArea.x + workArea.width - width - margin);
  const minY = workArea.y + margin;
  const maxY = Math.max(minY, workArea.y + workArea.height - height - margin);
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
    width: Math.round(width),
    height: Math.round(height),
  };
}
