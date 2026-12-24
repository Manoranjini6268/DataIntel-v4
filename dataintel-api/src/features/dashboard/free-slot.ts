import { GRID_COLUMNS } from './dtos/dashboard.dto';

export interface Slot {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a newly pinned chart goes: beside a chart when its row has room, else on a new
 * row below everything. Gaps higher up are left alone, since someone may have meant them.
 */
export function slotForNew(charts: Slot[], width: number): { x: number; y: number } {
  const bottom = Math.max(0, ...charts.map((c) => c.y + c.height));
  const lastRow = Math.max(0, ...charts.map((c) => c.y));
  const inLastRow = charts.filter((c) => c.y + c.height > lastRow);
  const x = Math.max(0, ...inLastRow.map((c) => c.x + c.width));
  return charts.length && x + width <= GRID_COLUMNS ? { x, y: lastRow } : { x: 0, y: bottom };
}
