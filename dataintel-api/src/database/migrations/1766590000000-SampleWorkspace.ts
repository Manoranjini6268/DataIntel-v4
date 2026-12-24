import { MigrationInterface, QueryRunner } from 'typeorm';

/** Marks workspaces that hold the made-up sample shop instead of someone's own data. */
export class SampleWorkspace1766590000000 implements MigrationInterface {
  name = 'SampleWorkspace1766590000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `tenant` ADD COLUMN `is_sample` tinyint(1) NOT NULL DEFAULT 0');
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `tenant` DROP COLUMN `is_sample`');
  }
}
