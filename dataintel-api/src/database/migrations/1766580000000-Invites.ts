import { MigrationInterface, QueryRunner } from 'typeorm';

/** Pending workspace invitations. A row is deleted when it is accepted or withdrawn; the audit log keeps the history. */
export class Invites1766580000000 implements MigrationInterface {
  name = 'Invites1766580000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE \`workspace_invite\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`tenant_id\` int NOT NULL,
        \`email\` varchar(254) NOT NULL,
        \`role\` enum('OWNER','ADMIN','MEMBER') NOT NULL,
        \`token_hash\` char(64) NOT NULL,
        \`invited_by\` int NOT NULL,
        \`created_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`uq_workspace_invite_token\` (\`token_hash\`),
        UNIQUE INDEX \`uq_workspace_invite_email\` (\`tenant_id\`, \`email\`),
        CONSTRAINT \`fk_workspace_invite_tenant_id\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenant\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_workspace_invite_invited_by\` FOREIGN KEY (\`invited_by\`) REFERENCES \`app_user\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `workspace_invite`');
  }
}
