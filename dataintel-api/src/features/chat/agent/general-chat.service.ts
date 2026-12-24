import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Agent } from '@mastra/core/agent';
import { TracedTurn, TracingService } from '../../tracing/tracing.service';
import { agentModel, reasoningProviderOptions } from './model.constant';
import type { HistoryMessage } from './datasource-agent.service';

const GENERAL_INSTRUCTIONS = `You are DataIntel, a helpful, knowledgeable assistant. Answer the user's question clearly and accurately in Markdown, as long as it needs to be and no longer.

No datasource is connected to this conversation, so you cannot see or query the user's data. If the user asks about their own data (their sales, orders, tables, indices or any figures held in their systems), do not invent numbers: say that you can answer it once they pick a MySQL or Elasticsearch datasource from the selector at the top of the chat. You can still explain concepts, write example SQL or Elasticsearch queries, and help them think through an analysis.`;

/** General Chat: a plain assistant for turns with no datasource. It has no tools, so it cannot query anything. */
@Injectable()
export class GeneralChatService implements OnModuleInit {
  private readonly logger = new Logger(GeneralChatService.name);
  private agent?: Agent;
  private readonly model = agentModel();

  constructor(private readonly tracing: TracingService) {}

  async onModuleInit(): Promise<void> {
    this.agent = new Agent({ id: 'dataintel-general-chat', name: 'General Chat', instructions: GENERAL_INSTRUCTIONS, model: this.model.model });
    await this.tracing.watch(this.agent);
    this.logger.log(`General Chat ready on [${this.model.model}]`);
  }

  /** Streams the reply as it is written and returns all of it. */
  async answer(input: { turn: TracedTurn; history: HistoryMessage[]; question: string; onDelta: (text: string) => void; abortSignal?: AbortSignal }): Promise<string> {
    const providerOptions = reasoningProviderOptions(this.model.model, 'low');
    const stream = await (this.agent as Agent).stream(
      [...input.history, { role: 'user' as const, content: input.question }] as never,
      {
        ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
        ...(providerOptions ? { providerOptions } : {}),
        ...this.tracing.runOptions('General chat', input.turn),
      } as never,
    );
    const reader = (stream.textStream as ReadableStream<string>).getReader();
    let text = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        text += value;
        input.onDelta(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (!text.trim()) throw new Error('General Chat returned an empty reply');
    return text.trim();
  }
}
