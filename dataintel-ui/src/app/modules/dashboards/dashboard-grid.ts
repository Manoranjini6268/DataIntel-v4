/** Grid geometry shared by the dashboard page; the API enforces the same bounds. */
export const GRID_COLUMNS = 12;
export const ROW_HEIGHT_PX = 56;
export const GAP_PX = 16;
export const MIN_WIDTH = 3;
export const MIN_HEIGHT = 3;
export const MAX_HEIGHT = 16;

/**
 * Below this width (a phone) the charts stack in one column. Above it the full
 * 12-column grid is shown and charts can be arranged, so the layout looks the same
 * on any desktop or tablet window and can be edited in all of them.
 */
const STACK_BELOW_PX = 640;

export function columnsFor(containerWidth: number): number {
  return containerWidth >= STACK_BELOW_PX ? GRID_COLUMNS : 1;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Which edges a resize handle moves. */
export type ResizeEdge = 'e' | 's' | 'se';

/** A chart's cell on the grid: left column, top row, columns and rows spanned. */
export interface Cell {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function overlaps(a: Cell, b: Cell): boolean {
  return a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const readingOrder = (a: Cell, b: Cell) => a.y - b.y || a.x - b.x || a.id - b.id;

/**
 * Settles a layout so no two charts overlap, without moving anything that does not
 * have to move: charts stay exactly where they were put, empty space included. The
 * `anchor` chart (the one being dragged or resized) is placed first, exactly where the
 * user put it; every other chart keeps its place unless something now covers it, in
 * which case it moves straight down just far enough to clear it.
 */
export function settle(cells: Cell[], anchorId?: number): Cell[] {
  const anchor = cells.find((c) => c.id === anchorId);
  const rest = cells.filter((c) => c.id !== anchorId).sort(readingOrder);
  const placed: Cell[] = [];
  for (const cell of anchor ? [anchor, ...rest] : rest) {
    const next = { ...cell };
    for (let blocker = placed.find((p) => overlaps(next, p)); blocker; blocker = placed.find((p) => overlaps(next, p))) {
      next.y = blocker.y + blocker.h;
    }
    placed.push(next);
  }
  return placed;
}

/** The layout after moving or resizing one chart to `target`. */
export function place(cells: Cell[], target: Cell): Cell[] {
  return settle(cells.map((c) => (c.id === target.id ? target : c)), target.id);
}

/**
 * The layout as a narrower grid shows it. Six columns halve every place and width and
 * settle the result; one column stacks the charts in reading order. Stored places are
 * never changed by this, only how they are drawn.
 */
export function fitTo(cells: Cell[], columns: number): Cell[] {
  if (columns >= GRID_COLUMNS) return cells;
  if (columns === 1) {
    let y = 0;
    return [...cells].sort(readingOrder).map((c) => {
      const cell = { ...c, x: 0, w: 1, y };
      y += c.h;
      return cell;
    });
  }
  const scale = GRID_COLUMNS / columns;
  return settle(
    cells.map((c) => {
      const w = clamp(Math.round(c.w / scale), 1, columns);
      return { ...c, w, x: clamp(Math.floor(c.x / scale), 0, columns - w) };
    }),
  );
}
