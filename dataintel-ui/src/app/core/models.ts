import type { PercentUnit } from './format';

export type DatasourceType = 'MYSQL' | 'ELASTICSEARCH';
export type DatasourceStatus = 'CONNECTED' | 'FAILED' | 'UNTESTED';

export interface Datasource {
  id: number;
  name: string;
  type: DatasourceType;
  host: string;
  port: number | null;
  databaseName: string | null;
  username: string | null;
  useSsl: boolean;
  status: DatasourceStatus;
  lastError: string | null;
  lastTestedAt: string | null;
  createdAt: string;
}

export interface DatasourceForm {
  name: string;
  type: DatasourceType;
  host: string;
  port: number | null;
  databaseName: string;
  username: string;
  password: string;
  useSsl: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  serverVersion?: string;
  message?: string;
}

export interface ManifestColumn {
  name: string;
  type: string;
  primaryKey?: boolean | null;
  references?: string | null;
  values?: string[] | null;
}

export interface ManifestModel {
  name: string;
  kind: 'table' | 'view' | 'index';
  rowEstimate?: number | null;
  columns: ManifestColumn[];
}

export interface Manifest {
  models: ManifestModel[];
  relationships: { fromModel: string; fromColumn: string; toModel: string; toColumn: string }[];
}

export type ToolCallStatus = 'RUNNING' | 'SUCCESS' | 'FAILURE';

export interface ChatToolCall {
  id: string;
  toolName: string;
  status: ToolCallStatus;
  args?: Record<string, unknown>;
  executedQuery?: string;
  rowCount?: number;
  error?: string;
  durationMs?: number;
  /** The query hit the row limit, so its result is not complete. */
  truncated?: boolean;
}

export interface ChatColumn {
  field: string;
  header: string;
  semanticType?: string;
  unit?: PercentUnit;
}

export interface ChatTable {
  title?: string;
  resultId?: string;
  columns: ChatColumn[];
  rows: Record<string, unknown>[];
  totalRows?: number;
}

export interface ChatKpi {
  field: string;
  label: string;
  value: unknown;
  semanticType?: string;
  unit?: PercentUnit;
}

export interface ChatChart {
  title?: string;
  chartType: string;
  config: Record<string, unknown>;
  resultId?: string;
}

export interface ChatQuery {
  resultId: string;
  purpose?: string;
  query: string;
  rowCount: number;
}

export interface ChatMessageContent {
  message: string;
  charts?: ChatChart[];
  tables?: ChatTable[];
  kpis?: ChatKpi[];
  followUps?: string[];
  queries?: ChatQuery[];
  error?: boolean;
  /** The datasource the turn was asked with; null for General Chat. Older messages lack it. */
  datasourceId?: number | null;
}

export interface ChatMessage {
  id?: number;
  role: 'USER' | 'ASSISTANT';
  content: ChatMessageContent;
  toolCalls: ChatToolCall[];
  createdAt?: string;
  /** Client-only: the answer is still streaming. */
  streaming?: boolean;
}

export interface ConversationSummary {
  id: number;
  title: string;
  datasourceId: number | null;
  datasourceName?: string;
  datasourceType?: DatasourceType;
  updatedAt: string;
}

export interface ConversationMessages {
  conversation: { id: number; title: string; datasourceId: number | null };
  messages: ChatMessage[];
}

export type ChatStreamEvent =
  | { type: 'conversation'; conversationId: number; title: string; datasourceId: number | null }
  | { type: 'step'; id: string; toolName: string; status: ToolCallStatus }
  | { type: 'delta'; text: string }
  | { type: 'reset' }
  | { type: 'done'; conversationId: number; messageId: number; response: ChatMessageContent; toolCalls: ChatToolCall[] }
  | { type: 'error'; code: string; message: string };

export interface DashboardSummary {
  id: number;
  name: string;
  chartCount: number;
  updatedAt: string;
}

export interface PinnedChart {
  id: number;
  title: string;
  chartType: string;
  config: Record<string, unknown>;
  query: string;
  datasourceId: number;
  datasourceName?: string;
  datasourceType?: DatasourceType;
  position: number;
  /** Left column on the 12-column grid, from 0. */
  x: number;
  /** Top row, from 0. */
  y: number;
  /** Columns of the 12-column grid. */
  width: number;
  /** Grid rows. */
  height: number;
  lastRefreshedAt: string | null;
  lastError: string | null;
}

export interface DashboardDetail {
  id: number;
  name: string;
  charts: PinnedChart[];
}

export interface ChartPin {
  chartId: number;
  dashboardId: number;
  dashboardName: string;
  messageId: number;
  chartIndex: number;
}
