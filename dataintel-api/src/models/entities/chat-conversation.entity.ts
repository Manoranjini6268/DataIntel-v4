import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Datasource } from './datasource.entity';
import { ChatMessage } from './chat-message.entity';

/**
 * A chat thread. With a datasource its questions go to the Datasource Agent; without
 * one it is General Chat. The datasource can change between turns: this holds the one
 * chosen last, and each message records the one it was asked with. Its messages belong
 * to the tenant through it.
 */
@Entity('chat_conversation')
@Index('idx_chat_conversation_tenant_updated', ['tenantId', 'updatedAt'])
export class ChatConversation {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tenant_id', type: 'int' })
  tenantId: number;

  @Column({ name: 'datasource_id', type: 'int', nullable: true })
  datasourceId: number | null;

  @Column({ type: 'varchar', length: 255, default: 'New Chat' })
  title: string;

  @Column({ name: 'created_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP', onUpdate: 'CURRENT_TIMESTAMP' })
  updatedAt: Date;

  @ManyToOne(() => Datasource, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'datasource_id', foreignKeyConstraintName: 'fk_chat_conversation_datasource_id' })
  datasource: Datasource | null;

  @OneToMany(() => ChatMessage, (message) => message.conversation)
  messages: ChatMessage[];
}
