import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ChatConversation } from './chat-conversation.entity';
import type { ChatMessageContent, ChatToolCall } from '../../features/chat/agent/chat-agent-context';

export enum ChatMessageRole {
  USER = 'USER',
  ASSISTANT = 'ASSISTANT',
}

@Entity('chat_message')
@Index('idx_chat_message_conversation_created', ['conversationId', 'createdAt'])
export class ChatMessage {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'conversation_id', type: 'int' })
  conversationId: number;

  @Column({ type: 'enum', enum: ChatMessageRole })
  role: ChatMessageRole;

  /** The question text, or the answer with its charts, tables and KPIs. */
  @Column({ type: 'json' })
  content: ChatMessageContent;

  /** The tool calls behind an answer, with every query it ran. Null on user messages. */
  @Column({ name: 'tool_calls', type: 'json', nullable: true })
  toolCalls: ChatToolCall[] | null;

  @Column({ name: 'created_at', type: 'timestamp', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date;

  @ManyToOne(() => ChatConversation, (conversation) => conversation.messages, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversation_id', foreignKeyConstraintName: 'fk_chat_message_conversation_id' })
  conversation: ChatConversation;
}
