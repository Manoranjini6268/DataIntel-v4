import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChatConversation } from '../../models/entities/chat-conversation.entity';
import { ChatMessage, ChatMessageRole } from '../../models/entities/chat-message.entity';
import { DatasourceService } from '../datasource/datasource.service';
import { EngineClient } from '../engine/engine.client';
import { EngineError } from '../engine/engine.types';
import { DatasourceAgentService, HistoryMessage } from './agent/datasource-agent.service';
import { GeneralChatService } from './agent/general-chat.service';
import { ChatMessageContent } from './agent/chat-agent-context';
import { ChatUsageService } from './chat-usage.service';
import { CHAT_STREAM_EVENT, ChatStreamEmitter } from './dtos/chat-stream.dto';

/** Earlier messages a turn sees: enough for follow-ups, short enough to stay cheap. */
const HISTORY_MESSAGES = 12;
const TITLE_LENGTH = 60;

/** Whose conversations: they are private to one user of one workspace. */
export interface ChatOwner {
  tenantId: number;
  userId: number;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @InjectRepository(ChatConversation) private readonly conversations: Repository<ChatConversation>,
    @InjectRepository(ChatMessage) private readonly messages: Repository<ChatMessage>,
    private readonly datasources: DatasourceService,
    private readonly engine: EngineClient,
    private readonly agent: DatasourceAgentService,
    private readonly general: GeneralChatService,
    private readonly usage: ChatUsageService,
  ) {}

  /**
   * One chat turn, streamed. Everything that can refuse the turn — a missing
   * conversation, an unconfigured agent — throws before the first event, so the caller
   * still gets an ordinary JSON error; anything after that arrives as an `error` event.
   */
  async streamMessage(
    owner: ChatOwner,
    question: string,
    emit: ChatStreamEmitter,
    options: { conversationId?: number; datasourceId?: number | null; signal?: AbortSignal },
  ): Promise<void> {
    const { tenantId } = owner;
    this.agent.assertAvailable();
    const conversation = await this.conversationFor(owner, options.conversationId, options.datasourceId, question);
    const datasourceId = conversation.datasourceId;
    const datasource = datasourceId ? await this.datasources.get(tenantId, datasourceId) : null;

    await this.usage.take(owner.userId);
    const history = await this.history(conversation.id);
    await this.messages.save(
      this.messages.create({ conversationId: conversation.id, role: ChatMessageRole.USER, content: { message: question, datasourceId } }),
    );
    emit({ type: CHAT_STREAM_EVENT.CONVERSATION, conversationId: conversation.id, title: conversation.title, datasourceId });

    const turn = { tenantId, userId: owner.userId, conversationId: conversation.id };
    try {
      if (!datasource) {
        // General Chat: a plain answer, and nothing is ever queried.
        const message = await this.general.answer({
          turn,
          history,
          question,
          onDelta: (text) => emit({ type: CHAT_STREAM_EVENT.DELTA, text }),
          abortSignal: options.signal,
        });
        const content: ChatMessageContent = { message, datasourceId: null };
        const saved = await this.messages.save(
          this.messages.create({ conversationId: conversation.id, role: ChatMessageRole.ASSISTANT, content, toolCalls: [] }),
        );
        await this.conversations.update({ id: conversation.id }, { updatedAt: new Date() });
        emit({ type: CHAT_STREAM_EVENT.DONE, conversationId: conversation.id, messageId: saved.id, response: content, toolCalls: [] });
        return;
      }

      const schema = await this.engine.schemaContext({ tenantId, sourceId: datasource.id }, question);
      if (schema.degraded && schema.warnings.length) this.logger.warn(`Schema retrieval degraded: ${schema.warnings.join('; ')}`);

      const { content, toolCalls } = await this.agent.answer({
        turn,
        datasource,
        schema,
        history,
        question,
        onDelta: (text) => emit({ type: CHAT_STREAM_EVENT.DELTA, text }),
        onReset: () => emit({ type: CHAT_STREAM_EVENT.RESET }),
        onToolCallEvent: (event) => emit({ type: CHAT_STREAM_EVENT.STEP, ...event }),
        abortSignal: options.signal,
      });

      const answer: ChatMessageContent = { ...content, datasourceId: datasource.id };
      const saved = await this.messages.save(
        this.messages.create({ conversationId: conversation.id, role: ChatMessageRole.ASSISTANT, content: answer, toolCalls }),
      );
      await this.conversations.update({ id: conversation.id }, { updatedAt: new Date() });
      emit({ type: CHAT_STREAM_EVENT.DONE, conversationId: conversation.id, messageId: saved.id, response: answer, toolCalls });
    } catch (err) {
      const aborted = options.signal?.aborted;
      const { code, message } = streamError(err, aborted);
      this.logger.error(`Chat turn failed (${code}): ${err instanceof Error ? err.stack : String(err)}`);
      // The thread keeps an answer for the question, so it never reads as unanswered.
      await this.messages
        .save(
          this.messages.create({
            conversationId: conversation.id,
            role: ChatMessageRole.ASSISTANT,
            content: { message, error: true, datasourceId } as ChatMessageContent,
          }),
        )
        .catch(() => undefined);
      emit({ type: CHAT_STREAM_EVENT.ERROR, code, message });
    }
  }

  private async conversationFor(
    owner: ChatOwner,
    conversationId: number | undefined,
    datasourceId: number | null | undefined,
    question: string,
  ): Promise<ChatConversation> {
    // A datasource that is named must be the tenant's; null switches to General Chat.
    if (datasourceId) await this.datasources.get(owner.tenantId, datasourceId);
    if (conversationId) {
      const conversation = await this.getConversation(owner, conversationId);
      if (datasourceId !== undefined && datasourceId !== conversation.datasourceId) {
        await this.conversations.update({ id: conversation.id }, { datasourceId });
        conversation.datasourceId = datasourceId;
      }
      return conversation;
    }
    return this.conversations.save(
      this.conversations.create({ ...ownedBy(owner), datasourceId: datasourceId ?? null, title: titleFrom(question) }),
    );
  }

  /** Earlier turns as the agent reads them, with the SQL behind each answer for follow-ups. */
  private async history(conversationId: number): Promise<HistoryMessage[]> {
    const rows = await this.messages.find({
      where: { conversationId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: HISTORY_MESSAGES,
    });
    return rows.reverse().map((row) => {
      if (row.role === ChatMessageRole.USER) return { role: 'user' as const, content: row.content.message };
      const queries = (row.content.queries ?? []).map((q) => `- ${q.query.replace(/\s+/g, ' ')} (${q.rowCount} rows)`);
      return {
        role: 'assistant' as const,
        content: [row.content.message, ...(queries.length ? ['', 'SQL behind this answer:', ...queries] : [])].join('\n'),
      };
    });
  }

  async listConversations(owner: ChatOwner, datasourceId?: number) {
    const rows = await this.conversations.find({
      where: { ...ownedBy(owner), ...(datasourceId ? { datasourceId } : {}) },
      relations: { datasource: true },
      order: { updatedAt: 'DESC' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      datasourceId: row.datasourceId,
      datasourceName: row.datasource?.name,
      datasourceType: row.datasource?.type,
      updatedAt: row.updatedAt,
    }));
  }

  async getConversation(owner: ChatOwner, id: number): Promise<ChatConversation> {
    const conversation = await this.conversations.findOne({ where: { id, ...ownedBy(owner) } });
    if (!conversation) throw new NotFoundException({ code: 'ERR_NF_CONVERSATION', message: 'Conversation not found' });
    return conversation;
  }

  async getMessages(owner: ChatOwner, id: number) {
    const conversation = await this.getConversation(owner, id);
    const messages = await this.messages.find({ where: { conversationId: id }, order: { createdAt: 'ASC', id: 'ASC' } });
    return {
      conversation: { id: conversation.id, title: conversation.title, datasourceId: conversation.datasourceId },
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        toolCalls: m.toolCalls ?? [],
        createdAt: m.createdAt,
      })),
    };
  }

  async rename(owner: ChatOwner, id: number, title: string) {
    await this.getConversation(owner, id);
    await this.conversations.update({ id, ...ownedBy(owner) }, { title });
    return { id, title };
  }

  async remove(owner: ChatOwner, id: number) {
    await this.getConversation(owner, id);
    await this.conversations.delete({ id, ...ownedBy(owner) });
    return { deleted: true };
  }
}

/** Only the two owner columns: callers pass a wider session object. */
const ownedBy = ({ tenantId, userId }: ChatOwner) => ({ tenantId, userId });

function titleFrom(question: string): string {
  const flat = question.replace(/\s+/g, ' ').trim();
  return flat.length > TITLE_LENGTH ? `${flat.slice(0, TITLE_LENGTH - 1)}…` : flat || 'New Chat';
}

function streamError(err: unknown, aborted?: boolean): { code: string; message: string } {
  if (aborted) return { code: 'ERR_CHAT_CANCELLED', message: 'The answer was stopped before it finished.' };
  if (err instanceof EngineError) {
    return {
      code: `ERR_ENGINE_${err.body.code}`,
      message:
        err.body.code === 'ENGINE_UNREACHABLE'
          ? 'DataIntel could not reach the service that runs queries, so your data was not read. Try again in a minute.'
          : `The datasource could not be read: ${err.body.message}`,
    };
  }
  return { code: 'ERR_CHAT_FAILED', message: 'Sorry — I could not finish that answer. Please try again.' };
}
