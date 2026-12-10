/** Grid geometry shared by the dashboard page; the API enforces the same bounds. */
export const GRID_COLUMNS = 12;
export const ROW_HEIGHT_PX = 56;
export const GAP_PX = 16;
export const MIN_WIDTH = 3;
export const MIN_HEIGHT = 3;
export const MAX_HEIGHT = 16;

/** Below these container widths the grid drops to 6 columns, then to one. */
const MEDIUM_PX = 1100;
const NARROW_PX = 720;

export function columnsFor(containerWidth: number): number {
  if (containerWidth >= MEDIUM_PX) return GRID_COLUMNS;
  if (containerWidth >= NARROW_PX) return GRID_COLUMNS / 2;
  return 1;
}

/** A width stored in 12-column units, as the grid currently shows it. */
export function spanFor(width: number, columns: number): number {
  if (columns === 1) return 1;
  const scale = GRID_COLUMNS / columns;
  return Math.max(1, Math.min(columns, Math.round(width / scale)));
}

/** A span in the current grid, back in 12-column units for storage. */
export function widthFor(span: number, columns: number): number {
  return clamp(span * (GRID_COLUMNS / columns), MIN_WIDTH, GRID_COLUMNS);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Which edges a resize handle moves. */
export type ResizeEdge = 'e' | 's' | 'se';
