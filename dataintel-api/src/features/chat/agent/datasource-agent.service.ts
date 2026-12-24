import { Injectable, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Agent } from '@mastra/core/agent';
import { RequestContext } from '@mastra/core/request-context';
import { EngineClient } from '../../engine/engine.client';
import { SchemaContext } from '../../engine/engine.types';
import { Datasource } from '../../../models/entities/datasource.entity';
import { TracedTurn, TracingService } from '../../tracing/tracing.service';
import { buildDatasourceTools, TOOL_NAMES } from './datasource-tools';
import { buildAgentInstructions, turnContextPrompt } from './datasource-agent.prompts';
import { ChartCompilerService, supportedChartTypes } from './chart-compiler.service';
import { agentModel, answerEffort, providerKeyName, reasoningProviderOptions } from './model.constant';
import { StreamingMessageExtractor } from './streaming-message.extractor';
import {
  AgentResponse,
  ChatMessageContent,
  ChatToolCall,
  ToolCallEvent,
  TURN_CONTEXT_KEY,
  TurnContext,
} from './chat-agent-context';

/** Steps one turn may take: describe, check values, query, retry a failure, answer — with slack. */
const MAX_AGENT_STEPS = 16;
/** Finish reasons that mean the model stopped before its answer was complete. */
const INCOMPLETE_FINISH_REASONS = new Set(['length', 'content-filter', 'error']);

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface TurnInput {
  turn: TracedTurn;
  datasource: Datasource;
  schema: SchemaContext;
  history: HistoryMessage[];
  question: string;
  onDelta: (text: string) => void;
  /** The streamed answer so far was thrown away and the turn is being retried. */
  onReset: () => void;
  onToolCallEvent: (event: ToolCallEvent) => void;
  abortSignal?: AbortSignal;
}

export interface TurnOutput {
  content: ChatMessageContent;
  toolCalls: ChatToolCall[];
}

/**
 * The one agent DataIntel-v4 has. Where CDMP's supervisor routes a question to one of
 * five specialists and rewrites their answer, this agent reads the datasource's schema,
 * writes the queries, has the engine validate and run them, and writes the answer — so
 * there is one model loop per turn, and the rows a chart is drawn from are the rows its
 * own query returned.
 */
@Injectable()
export class DatasourceAgentService implements OnModuleInit {
  private readonly logger = new Logger(DatasourceAgentService.name);
  private agent?: Agent;
  private readonly model = agentModel();
  private readonly answerEffort = answerEffort();

  constructor(
    private readonly engine: EngineClient,
    private readonly charts: ChartCompilerService,
    private readonly tracing: TracingService,
  ) {}

  async onModuleInit(): Promise<void> {
    const chartTypes = supportedChartTypes();
    this.agent = new Agent({
      id: 'dataintel-datasource-agent',
      name: 'Datasource Agent',
      instructions: buildAgentInstructions(chartTypes),
      model: this.model.model,
      tools: buildDatasourceTools(this.engine),
    });
    await this.tracing.watch(this.agent);
    const keyName = providerKeyName(this.model.model);
    this.logger.log(
      `Datasource Agent ready on [${this.model.model}] (${this.model.reasoningEffort} effort)` +
        (process.env[keyName] ? '' : ` — ${keyName} is not set, so chat turns will be refused`),
    );
  }

  /** Raised before a stream opens, so the caller still gets an ordinary JSON error. */
  assertAvailable(): void {
    const keyName = providerKeyName(this.model.model);
    if (!this.agent || !process.env[keyName]) {
      throw new ServiceUnavailableException({
        code: 'ERR_CHAT_UNAVAILABLE',
        message: `The Datasource Agent is not configured: set ${keyName} for model ${this.model.model}.`,
      });
    }
  }

  async answer(input: TurnInput): Promise<TurnOutput> {
    this.assertAvailable();
    const agent = this.agent as Agent;

    const run = async (retryNote?: string): Promise<{ text: string; finishReason?: string; turn: TurnContext }> => {
      const turn: TurnContext = {
        tenantId: input.turn.tenantId,
        datasource: input.datasource,
        schema: input.schema,
        results: new Map(),
        toolCalls: [],
        queryCount: 0,
        onToolCallEvent: input.onToolCallEvent,
      };
      const requestContext = new RequestContext<Record<string, unknown>>();
      requestContext.set(TURN_CONTEXT_KEY, turn);

      const system = [turnContextPrompt(input.datasource, input.schema), ...(retryNote ? [retryNote] : [])].join('\n\n');
      const providerOptions = reasoningProviderOptions(this.model.model, this.model.reasoningEffort);
      const answerOptions = reasoningProviderOptions(this.model.model, this.answerEffort);

      const stream = await agent.stream(
        [...input.history, { role: 'user' as const, content: input.question }] as never,
        {
          maxSteps: MAX_AGENT_STEPS,
          requestContext,
          system,
          ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
          ...(providerOptions ? { providerOptions } : {}),
          ...this.tracing.runOptions('Datasource question', input.turn, {
            datasource: `datasource-${input.datasource.id}`,
            datasourceType: input.datasource.type,
            attempt: retryNote ? 2 : 1,
          }),
          // The step after a query returned data usually only writes the answer from rows
          // it already holds: CDMP measured the full effort there buying no accuracy.
          ...(answerOptions && this.answerEffort !== this.model.reasoningEffort
            ? {
                prepareStep: ({ steps }: { steps?: Array<{ toolResults?: Array<{ toolName?: string; output?: unknown; result?: unknown }> }> }) =>
                  previousStepQueriedData(steps) ? { providerOptions: answerOptions } : undefined,
              }
            : {}),
        } as never,
      );

      const text = await this.consumeTextStream(stream.textStream as ReadableStream<string>, input.onDelta);
      const finishReason = (await stream.finishReason) as string | undefined;
      return { text, finishReason, turn };
    };

    let attempt = await run();
    let response = this.settle(attempt.text, attempt.finishReason);

    // One retry for a turn that produced nothing usable — an empty reply, or one cut off
    // mid-answer. The streamed text is cleared first so the user is not left reading it.
    if (!response) {
      this.logger.warn(`Datasource Agent reply unusable (finishReason: ${attempt.finishReason}); retrying once`);
      input.onReset();
      attempt = await run(
        'Your previous attempt at this question produced no usable answer. Work through it again and finish with the JSON object described in RESPONSE FORMAT.',
      );
      response = this.settle(attempt.text, attempt.finishReason);
    }
    if (!response) throw new Error(`Datasource Agent returned no usable answer (finishReason: ${attempt.finishReason})`);

    const content = this.charts.toClientContent(response, attempt.turn.results, input.question);
    return { content, toolCalls: attempt.turn.toolCalls };
  }

  /** The parsed answer, or undefined when there is nothing a user could be shown. */
  private settle(text: string, finishReason?: string): AgentResponse | undefined {
    if (!text?.trim()) return undefined;
    if (finishReason && INCOMPLETE_FINISH_REASONS.has(finishReason)) {
      const parsed = parseResponse(text);
      // A cut that fell after a complete message still answers; one inside it does not.
      return parsed.complete ? parsed.response : undefined;
    }
    const { response } = parseResponse(text);
    return response.message ? response : undefined;
  }

  /** Reads the model's text to the end, streaming the part that belongs in the chat bubble. */
  private async consumeTextStream(textStream: ReadableStream<string>, onDelta: (text: string) => void): Promise<string> {
    const extractor = new StreamingMessageExtractor();
    const reader = textStream.getReader();
    let text = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        text += value;
        const delta = extractor.push(value);
        if (delta) onDelta(delta);
      }
      const tail = extractor.flush();
      if (tail) onDelta(tail);
    } finally {
      reader.releaseLock();
    }
    return text;
  }
}

/** Whether the step before this one ran a query that came back without an error. */
export function previousStepQueriedData(
  steps: Array<{ toolResults?: Array<{ toolName?: string; output?: unknown; result?: unknown }> }> | undefined,
): boolean {
  const last = steps?.at(-1);
  return (last?.toolResults ?? []).some((result) => {
    if (result?.toolName !== TOOL_NAMES.RUN) return false;
    let output = result.output ?? result.result;
    if (output && typeof output === 'object' && 'type' in output && 'value' in output) output = (output as { value: unknown }).value;
    return Boolean(output && typeof output === 'object' && 'resultId' in output);
  });
}

/**
 * The agent's JSON answer, dug out of whatever it wrote around it: a fence, a line of
 * preamble, or prose alone (which is still an answer — its text becomes the message).
 * `complete` says the object parsed whole.
 */
export function parseResponse(text: string): { response: AgentResponse; complete: boolean } {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const candidate = trimmed.slice(start, end + 1);
    try {
      const parsed = JSON.parse(candidate) as AgentResponse;
      if (parsed && typeof parsed.message === 'string') {
        const prose = trimmed.slice(0, start).trim();
        return {
          response: { ...parsed, message: parsed.message.trim() || prose },
          complete: true,
        };
      }
    } catch {
      // Fall through to salvaging the message field.
    }
  }

  // A cut-off or malformed object: its message, when that string closed.
  const salvaged = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(trimmed);
  if (salvaged) {
    try {
      return { response: { message: JSON.parse(`"${salvaged[1]}"`) as string }, complete: true };
    } catch {
      // Not a valid JSON string; treat as unparseable.
    }
  }
  if (start === -1 && !/"message"/.test(trimmed)) {
    return { response: { message: trimmed }, complete: true };
  }
  return { response: { message: '' }, complete: false };
}
