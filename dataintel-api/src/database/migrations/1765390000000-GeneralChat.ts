import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A conversation no longer needs a datasource: without one it is General Chat. Removing
 * a datasource now keeps its conversations (as General Chat) instead of deleting them.
 */
export class GeneralChat1765390000000 implements MigrationInterface {
  name = 'GeneralChat1765390000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `chat_conversation` DROP FOREIGN KEY `fk_chat_conversation_datasource_id`');
    await queryRunner.query('ALTER TABLE `chat_conversation` MODIFY `datasource_id` int NULL');
    await queryRunner.query(
      'ALTER TABLE `chat_conversation` ADD CONSTRAINT `fk_chat_conversation_datasource_id` FOREIGN KEY (`datasource_id`) REFERENCES `datasource`(`id`) ON DELETE SET NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `chat_conversation` DROP FOREIGN KEY `fk_chat_conversation_datasource_id`');
    await queryRunner.query('DELETE FROM `chat_conversation` WHERE `datasource_id` IS NULL');
    await queryRunner.query('ALTER TABLE `chat_conversation` MODIFY `datasource_id` int NOT NULL');
    await queryRunner.query(
      'ALTER TABLE `chat_conversation` ADD CONSTRAINT `fk_chat_conversation_datasource_id` FOREIGN KEY (`datasource_id`) REFERENCES `datasource`(`id`) ON DELETE CASCADE',
    );
  }
}
