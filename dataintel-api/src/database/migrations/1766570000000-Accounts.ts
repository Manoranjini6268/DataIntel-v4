import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Users, workspace membership, sessions, emailed codes, the audit log and daily chat
 * usage. Conversations gain an owner: they are private to a user. Existing ones have
 * none until the first registered account claims the default workspace.
 */
export class Accounts1766570000000 implements MigrationInterface {
  name = 'Accounts1766570000000';

  public async up(q: QueryRunner): Promise<void> {
    const table = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
    await q.query(`
      CREATE TABLE \`app_user\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`email\` varchar(254) NOT NULL,
        \`name\` varchar(120) NOT NULL,
        \`password_hash\` varchar(255) NOT NULL,
        \`created_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`uq_app_user_email\` (\`email\`)
      ) ${table}`);
    await q.query(`
      CREATE TABLE \`workspace_member\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`tenant_id\` int NOT NULL,
        \`user_id\` int NOT NULL,
        \`role\` enum('OWNER','ADMIN','MEMBER') NOT NULL,
        \`created_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`uq_workspace_member\` (\`tenant_id\`, \`user_id\`),
        CONSTRAINT \`fk_workspace_member_tenant_id\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenant\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_workspace_member_user_id\` FOREIGN KEY (\`user_id\`) REFERENCES \`app_user\` (\`id\`) ON DELETE CASCADE
      ) ${table}`);
    await q.query(`
      CREATE TABLE \`auth_session\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`user_id\` int NOT NULL,
        \`tenant_id\` int NOT NULL,
        \`token_hash\` char(64) NOT NULL,
        \`user_agent\` varchar(255) NOT NULL DEFAULT '',
        \`ip\` varchar(64) NOT NULL DEFAULT '',
        \`created_at\` datetime(3) NOT NULL,
        \`last_seen_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        \`revoked_at\` datetime(3) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`uq_auth_session_token\` (\`token_hash\`),
        INDEX \`idx_auth_session_user\` (\`user_id\`),
        CONSTRAINT \`fk_auth_session_user_id\` FOREIGN KEY (\`user_id\`) REFERENCES \`app_user\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_auth_session_tenant_id\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenant\` (\`id\`) ON DELETE CASCADE
      ) ${table}`);
    await q.query(`
      CREATE TABLE \`auth_challenge\` (
        \`id\` char(36) NOT NULL,
        \`purpose\` enum('REGISTER','LOGIN','RESET') NOT NULL,
        \`email\` varchar(254) NOT NULL,
        \`user_id\` int NULL,
        \`registration\` json NULL,
        \`code_hash\` char(64) NOT NULL,
        \`attempts\` int NOT NULL DEFAULT 0,
        \`sends\` int NOT NULL DEFAULT 1,
        \`last_sent_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        \`consumed_at\` datetime(3) NULL,
        PRIMARY KEY (\`id\`),
        INDEX \`idx_auth_challenge_expires\` (\`expires_at\`),
        CONSTRAINT \`fk_auth_challenge_user_id\` FOREIGN KEY (\`user_id\`) REFERENCES \`app_user\` (\`id\`) ON DELETE CASCADE
      ) ${table}`);
    await q.query(`
      CREATE TABLE \`audit_event\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`tenant_id\` int NULL,
        \`user_id\` int NULL,
        \`action\` varchar(60) NOT NULL,
        \`detail\` varchar(255) NOT NULL DEFAULT '',
        \`ip\` varchar(64) NOT NULL DEFAULT '',
        \`created_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        INDEX \`idx_audit_event_tenant\` (\`tenant_id\`, \`created_at\`)
      ) ${table}`);
    // Counted apart from messages, so deleting a conversation does not give the turns back.
    await q.query(`
      CREATE TABLE \`chat_usage\` (
        \`user_id\` int NOT NULL,
        \`day\` date NOT NULL,
        \`turns\` int NOT NULL DEFAULT 0,
        PRIMARY KEY (\`user_id\`, \`day\`),
        CONSTRAINT \`fk_chat_usage_user_id\` FOREIGN KEY (\`user_id\`) REFERENCES \`app_user\` (\`id\`) ON DELETE CASCADE
      ) ${table}`);
    await q.query('ALTER TABLE `chat_conversation` ADD `user_id` int NULL AFTER `tenant_id`');
    await q.query('ALTER TABLE `chat_conversation` ADD INDEX `idx_chat_conversation_user_updated` (`tenant_id`, `user_id`, `updated_at`)');
    await q.query(
      'ALTER TABLE `chat_conversation` ADD CONSTRAINT `fk_chat_conversation_user_id` FOREIGN KEY (`user_id`) REFERENCES `app_user` (`id`) ON DELETE CASCADE',
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `chat_conversation` DROP FOREIGN KEY `fk_chat_conversation_user_id`');
    await q.query('ALTER TABLE `chat_conversation` DROP INDEX `idx_chat_conversation_user_updated`');
    await q.query('ALTER TABLE `chat_conversation` DROP COLUMN `user_id`');
    for (const t of ['chat_usage', 'audit_event', 'auth_challenge', 'auth_session', 'workspace_member', 'app_user']) {
      await q.query(`DROP TABLE \`${t}\``);
    }
  }
}
