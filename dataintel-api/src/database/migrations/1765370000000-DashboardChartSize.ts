import { MigrationInterface, QueryRunner } from 'typeorm';

/** Grid size of a pinned chart: columns of a 12-column grid, rows of a fixed row height. */
export class DashboardChartSize1765370000000 implements MigrationInterface {
  name = 'DashboardChartSize1765370000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `dashboard_chart` ADD `width` int NOT NULL DEFAULT 6, ADD `height` int NOT NULL DEFAULT 5');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `dashboard_chart` DROP COLUMN `height`, DROP COLUMN `width`');
  }
}
