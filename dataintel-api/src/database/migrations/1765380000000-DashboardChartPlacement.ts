import { MigrationInterface, QueryRunner } from 'typeorm';

const COLUMNS = 12;

/**
 * Where a pinned chart sits on the 12-column grid (its left column and top row), so a
 * chart can be placed in any free cell rather than only after the one before it.
 * Existing charts are laid out as they were shown: in order, wrapping onto new rows.
 */
export class DashboardChartPlacement1765380000000 implements MigrationInterface {
  name = 'DashboardChartPlacement1765380000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `dashboard_chart` ADD `grid_x` int NOT NULL DEFAULT 0, ADD `grid_y` int NOT NULL DEFAULT 0');
    const rows: { id: number; dashboard_id: number; width: number; height: number }[] = await queryRunner.query(
      'SELECT id, dashboard_id, width, height FROM `dashboard_chart` ORDER BY dashboard_id, position, id',
    );
    let board = -1;
    let x = 0;
    let y = 0;
    let rowHeight = 0;
    for (const row of rows) {
      if (row.dashboard_id !== board) [board, x, y, rowHeight] = [row.dashboard_id, 0, 0, 0];
      if (x + row.width > COLUMNS) [x, y, rowHeight] = [0, y + rowHeight, 0];
      await queryRunner.query('UPDATE `dashboard_chart` SET grid_x = ?, grid_y = ? WHERE id = ?', [x, y, row.id]);
      x += row.width;
      rowHeight = Math.max(rowHeight, row.height);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `dashboard_chart` DROP COLUMN `grid_y`, DROP COLUMN `grid_x`');
  }
}
