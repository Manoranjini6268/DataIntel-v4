import { MigrationInterface, QueryRunner } from 'typeorm';

export class Dashboards1765360000000 implements MigrationInterface {
  name = 'Dashboards1765360000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`dashboard\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`tenant_id\` int NOT NULL,
        \`name\` varchar(120) NOT NULL,
        \`created_at\` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`idx_dashboard_tenant\` (\`tenant_id\`),
        CONSTRAINT \`fk_dashboard_tenant_id\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenant\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await queryRunner.query(`
      CREATE TABLE \`dashboard_chart\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`dashboard_id\` int NOT NULL,
        \`datasource_id\` int NOT NULL,
        \`title\` varchar(255) NOT NULL,
        \`chart_type\` varchar(60) NOT NULL,
        \`query\` text NOT NULL,
        \`spec\` json NULL,
        \`config\` json NOT NULL,
        \`position\` int NOT NULL DEFAULT 0,
        \`source_message_id\` int NULL,
        \`source_chart_index\` int NULL,
        \`last_refreshed_at\` timestamp NULL,
        \`last_error\` varchar(1000) NULL,
        \`created_at\` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`idx_dashboard_chart_dashboard_position\` (\`dashboard_id\`, \`position\`),
        CONSTRAINT \`fk_dashboard_chart_dashboard_id\` FOREIGN KEY (\`dashboard_id\`) REFERENCES \`dashboard\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_dashboard_chart_datasource_id\` FOREIGN KEY (\`datasource_id\`) REFERENCES \`datasource\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `dashboard_chart`');
    await queryRunner.query('DROP TABLE `dashboard`');
  }
}
