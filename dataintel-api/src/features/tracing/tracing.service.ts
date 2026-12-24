import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { Agent } from '@mastra/core/agent';
import type { Mastra } from '@mastra/core/mastra';
import { isProduction } from '../../common/config';
import { SpanCleaner } from './span-cleaner';
import { tracingConfig } from './tracing-config';

/** Who asked, as Langfuse groups cost: ids only, never names or email addresses. */
export interface TracedTurn {
  tenantId: number;
  userId: number;
  conversationId: number;
}

/** Sends every model call's tokens to Langfuse, which works out the cost. Does nothing without keys. */
@Injectable()
export class TracingService implements OnModuleDestroy {
  private readonly logger = new Logger(TracingService.name);
  private readonly config = tracingConfig();
  private mastra?: Promise<Mastra>;

  /** Records every later run of this agent. */
  async watch(agent: Agent): Promise<void> {
    if (!this.config) return;
    this.mastra ??= this.start();
    (await this.mastra).addAgent(agent);
  }

  /** Call options that say whose run this is; empty when nothing is recorded. */
  runOptions(name: string, turn: TracedTurn, metadata: Record<string, string | number> = {}) {
    if (!this.config) return {};
    const hide = !this.config.recordContent;
    return {
      tracingOptions: {
        metadata: {
          traceName: name,
          userId: `user-${turn.userId}`,
          sessionId: `conversation-${turn.conversationId}`,
          langfuse: { workspace: `workspace-${turn.tenantId}`, ...metadata },
        },
        tags: [`workspace-${turn.tenantId}`],
        hideInput: hide,
        hideOutput: hide,
      },
    };
  }

  async onModuleDestroy(): Promise<void> {
    await (await this.mastra)?.shutdown();
  }

  /** Loaded only when it is used: these are large, and Jest cannot load them. */
  private async start(): Promise<Mastra> {
    const { baseUrl, publicKey, secretKey, recordContent } = this.config!;
    const [{ Mastra }, { SpanType }, { Observability }, { LangfuseExporter }] = await Promise.all([
      import('@mastra/core/mastra'),
      import('@mastra/core/observability'),
      import('@mastra/observability'),
      import('@mastra/langfuse'),
    ]);
    const exporter = new LangfuseExporter({
      baseUrl,
      publicKey,
      secretKey,
      // Named for the app, so it can be told apart in a Langfuse project that others use too.
      environment: isProduction() ? 'dataintel-production' : 'dataintel-development',
      realtime: !isProduction(),
    });
    this.logger.log(`Token usage goes to Langfuse at ${baseUrl}${recordContent ? ', with questions, answers and rows' : ', without any content'}`);
    return new Mastra({
      logger: false,
      observability: new Observability({
        configs: {
          langfuse: {
            serviceName: 'dataintel-api',
            exporters: [exporter],
            spanOutputProcessors: [new SpanCleaner(recordContent)],
            // The library's own bookkeeping: no tokens, and it buries the model calls and queries.
            excludeSpanTypes: [SpanType.MODEL_CHUNK, SpanType.PROCESSOR_RUN, SpanType.GENERIC],
          },
        },
      }),
    });
  }
}
