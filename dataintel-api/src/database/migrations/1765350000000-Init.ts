import { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1765350000000 implements MigrationInterface {
  name = 'Init1765350000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`tenant\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(120) NOT NULL,
        \`created_at\` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    // The default tenant every request belongs to until auth exists (common/tenant).
    await queryRunner.query("INSERT INTO `tenant` (`id`, `name`) VALUES (1, 'Default')");
    await queryRunner.query(`
      CREATE TABLE \`datasource\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`tenant_id\` int NOT NULL,
        \`name\` varchar(120) NOT NULL,
        \`type\` enum('MYSQL','ELASTICSEARCH') NOT NULL,
        \`host\` varchar(500) NOT NULL,
        \`port\` int NULL,
        \`database_name\` varchar(255) NULL,
        \`username\` varchar(255) NULL,
        \`password_encrypted\` text NULL,
        \`use_ssl\` tinyint NOT NULL DEFAULT 0,
        \`status\` enum('CONNECTED','FAILED','UNTESTED') NOT NULL DEFAULT 'UNTESTED',
        \`last_error\` text NULL,
        \`last_tested_at\` timestamp NULL,
        \`created_at\` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` timestamp(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`idx_datasource_tenant\` (\`tenant_id\`),
        CONSTRAINT \`fk_datasource_tenant_id\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenant\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await queryRunner.query(`
      CREATE TABLE \`chat_conversation\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`tenant_id\` int NOT NULL,
        \`datasource_id\` int NOT NULL,
        \`title\` varchar(255) NOT NULL DEFAULT 'New Chat',
        \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        INDEX \`idx_chat_conversation_tenant_updated\` (\`tenant_id\`, \`updated_at\`),
        CONSTRAINT \`fk_chat_conversation_tenant_id\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenant\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_chat_conversation_datasource_id\` FOREIGN KEY (\`datasource_id\`)
          REFERENCES \`datasource\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await queryRunner.query(`
      CREATE TABLE \`chat_message\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`conversation_id\` int NOT NULL,
        \`role\` enum('USER','ASSISTANT') NOT NULL,
        \`content\` json NOT NULL,
        \`tool_calls\` json NULL,
        \`created_at\` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        INDEX \`idx_chat_message_conversation_created\` (\`conversation_id\`, \`created_at\`),
        CONSTRAINT \`fk_chat_message_conversation_id\` FOREIGN KEY (\`conversation_id\`)
          REFERENCES \`chat_conversation\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `chat_message`');
    await queryRunner.query('DROP TABLE `chat_conversation`');
    await queryRunner.query('DROP TABLE `datasource`');
    await queryRunner.query('DROP TABLE `tenant`');
  }
}
