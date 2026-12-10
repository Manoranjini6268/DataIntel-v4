/** The dataintel-python-engine contract, as the API reads it. */

export interface EngineErrorBody {
  phase: 'catalog' | 'credentials' | 'connect' | 'compile' | 'validate' | 'execute' | 'internal';
  code: string;
  message: string;
  hint?: string | null;
}

export interface Envelope<T> {
  ok: boolean;
  data?: T;
  error?: EngineErrorBody;
}

export interface ConnectionTestResult {
  ok: boolean;
  serverVersion?: string;
  message?: string;
}

export interface ManifestColumn {
  name: string;
  type: string;
  nullable?: boolean | null;
  primaryKey?: boolean | null;
  references?: string | null;
  comment?: string | null;
  values?: string[] | null;
}

export interface ManifestModel {
  name: string;
  kind: 'table' | 'view' | 'index';
  rowEstimate?: number | null;
  comment?: string | null;
  columns: ManifestColumn[];
}

export interface Manifest {
  sourceId: number;
  tenantId: number;
  type: 'MYSQL' | 'ELASTICSEARCH';
  database: string;
  dialect: string;
  models: ManifestModel[];
  relationships: { fromModel: string; fromColumn: string; toModel: string; toColumn: string }[];
  version: number;
  compiledAt: number;
}

export interface SchemaContext {
  type: 'MYSQL' | 'ELASTICSEARCH';
  database: string;
  dialect: string;
  models: number;
  text: string;
  complete: boolean;
  strategy: string;
  degraded: boolean;
  warnings: string[];
}

export interface DescribeResult {
  text: string;
  missing: string[];
  available?: string[] | null;
  relationships: string[];
  strategy: string;
  degraded: boolean;
  warnings: string[];
}

export type ResultColumnType = 'number' | 'string' | 'date' | 'boolean' | 'unknown';

export interface ResultColumn {
  name: string;
  type: ResultColumnType;
}

export interface QueryResult {
  columns: ResultColumn[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  durationMs: number;
  /** The statement as the source ran it — after any LIMIT or transpiling. */
  sql: string;
  transpiled?: boolean;
  models?: string[];
}

/** An engine refusal or failure the caller can show or act on. */
export class EngineError extends Error {
  constructor(readonly body: EngineErrorBody) {
    super(body.message);
  }
}
