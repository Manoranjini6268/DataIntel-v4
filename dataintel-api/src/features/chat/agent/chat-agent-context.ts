import type { QueryResult, SchemaContext } from '../../engine/engine.types';
import type { Datasource } from '../../../models/entities/datasource.entity';

export const TOOL_CALL_RUNNING = 'RUNNING';
export type ToolCallEventStatus = typeof TOOL_CALL_RUNNING | 'SUCCESS' | 'FAILURE';

/** A tool call as it is stored with the answer and shown under it. */
export interface ChatToolCall {
  id: string;
  toolName: string;
  status: ToolCallEventStatus;
  args?: Record<string, unknown>;
  durationMs?: number;
  error?: string;
  /** The statement sent to the source, for a query. */
  executedQuery?: string;
  resultId?: string;
  rowCount?: number;
  truncated?: boolean;
}

/** What a percentage counts to: 1 (0.127) or 100 (12.7). */
export type PercentUnit = 'fraction' | 'percent';

export interface ChatTableColumn {
  field: string;
  header: string;
  /** What the column holds, as a Flint semantic type (Price, Count, YearMonth…). */
  semanticType?: string;
  unit?: PercentUnit;
}

export interface ChatTable {
  title?: string;
  columns: ChatTableColumn[];
  rows: Record<string, unknown>[];
  /** Rows the query returned, when more than are attached. */
  totalRows?: number;
  /** The query hit QUERY_MAX_ROWS, so even totalRows is not the whole result. */
  truncated?: boolean;
  resultId?: string;
}

/** One headline figure from a single-row result: "Total revenue: 48,210". */
export interface ChatKpi {
  field: string;
  label: string;
  value: unknown;
  semanticType?: string;
  unit?: PercentUnit;
}

/** What a chart was drawn from: enough to draw it again from fresh rows (a pinned chart). */
export interface ChartSpec {
  chartType: string;
  x?: string;
  y?: string | string[];
  color?: string;
}

export interface ChatChart {
  title?: string;
  chartType: string;
  /** A Chart.js configuration, compiled by Flint from the query's own rows. */
  config: Record<string, unknown>;
  resultId?: string;
  spec?: ChartSpec;
}

/** A stored message: the question as text, or the answer with what it showed. */
export interface ChatMessageContent {
  message: string;
  charts?: ChatChart[];
  tables?: ChatTable[];
  kpis?: ChatKpi[];
  followUps?: string[];
  /** Set on the stored reply of a turn that failed; `message` says what happened. */
  error?: boolean;
  /** The queries behind the answer, in run order, for "show SQL" and for follow-ups. */
  queries?: { resultId: string; query: string; rowCount: number }[];
  /** The datasource the turn was asked with; null for General Chat. */
  datasourceId?: number | null;
}

/** A chart the agent asks for: an encoding of one of this turn's query results. */
export interface AgentChartRequest {
  resultId: string;
  chartType: string;
  title?: string;
  x?: string;
  y?: string | string[];
  color?: string;
}

export interface AgentTableRequest {
  resultId: string;
  title?: string;
  columns?: string[];
}

/** The agent's final answer, as its JSON contract defines it. */
export interface AgentResponse {
  message: string;
  charts?: AgentChartRequest[];
  tables?: AgentTableRequest[];
  followUps?: string[];
}

export interface StoredResult {
  id: string;
  query: string;
  purpose?: string;
  result: QueryResult;
}

export interface ToolCallEvent {
  id: string;
  toolName: string;
  status: ToolCallEventStatus;
}

/**
 * Everything one turn's tools share: the datasource they may touch, the results their
 * queries returned, and the calls they made. Created per turn and handed to the tools
 * through Mastra's request context — never shared between turns.
 */
export interface TurnContext {
  tenantId: number;
  datasource: Datasource;
  schema: SchemaContext;
  results: Map<string, StoredResult>;
  toolCalls: ChatToolCall[];
  queryCount: number;
  /** Column values the agent has looked up, to tell a checked filter from a guessed one. */
  seenValues?: Set<string>;
  onToolCallEvent?: (event: ToolCallEvent) => void;
}

export const TURN_CONTEXT_KEY = 'turn';
