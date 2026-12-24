import { Injectable, Logger } from '@nestjs/common';
import {
  ConnectionTestResult,
  DescribeResult,
  EngineError,
  Envelope,
  Manifest,
  QueryResult,
  SchemaContext,
} from './engine.types';

/** Longer than the engine's own query timeout, so the engine reports a slow query itself. */
const REQUEST_TIMEOUT_MS = 90_000;

export interface SourceRef {
  tenantId: number;
  sourceId: number;
}

export interface UnsavedConnection {
  tenantId: number;
  type: 'MYSQL' | 'ELASTICSEARCH';
  host: string;
  port?: number | null;
  database?: string | null;
  username?: string | null;
  password?: string | null;
  useSsl?: boolean;
  sourceId?: number;
}

/**
 * The API's only way to a datasource. The API holds no database connection to one: it
 * sends a tenant id and a datasource id, and dataintel-python-engine resolves the
 * credentials, reflects the schema and runs the governed SQL — the split CDMP draws
 * between cdmp-api and cdmp-python-engine.
 */
@Injectable()
export class EngineClient {
  private readonly logger = new Logger(EngineClient.name);
  private readonly baseUrl = (process.env.ENGINE_URL ?? 'http://127.0.0.1:8100').replace(/\/$/, '');
  private readonly apiKey = process.env.ENGINE_API_KEY ?? '';

  testSaved(ref: SourceRef) {
    return this.call<ConnectionTestResult>('/v1/sources/test', ref);
  }

  testConnection(connection: UnsavedConnection) {
    return this.call<ConnectionTestResult>('/v1/sources/test-connection', connection);
  }

  forget(ref: SourceRef) {
    return this.call<{ forgotten: boolean }>('/v1/sources/forget', ref);
  }

  manifest(ref: SourceRef, refresh = false) {
    return this.call<Manifest>('/v1/manifest', { ...ref, refresh });
  }

  schemaContext(ref: SourceRef, question: string) {
    return this.call<SchemaContext>('/v1/schema/context', { ...ref, question });
  }

  describe(ref: SourceRef, models: string[], search?: string) {
    return this.call<DescribeResult>('/v1/schema/describe', { ...ref, models, ...(search ? { search } : {}) });
  }

  runQuery(ref: SourceRef, sql: string) {
    return this.call<QueryResult>('/v1/query/run', { ...ref, sql });
  }

  columnValues(ref: SourceRef, model: string, column: string, contains?: string) {
    return this.call<QueryResult>('/v1/query/values', { ...ref, model, column, ...(contains ? { contains } : {}) });
  }

  async health(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/healthz`, { signal: AbortSignal.timeout(3000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Posts to the engine and unwraps its envelope; an error envelope throws {@link EngineError}. */
  private async call<T>(path: string, body: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(this.apiKey ? { 'X-Engine-Key': this.apiKey } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      this.logger.error(`Engine unreachable at ${this.baseUrl} (is dataintel-python-engine running?): ${err}`);
      throw new EngineError({
        phase: 'internal',
        code: 'ENGINE_UNREACHABLE',
        message: 'DataIntel could not reach the service that runs queries. Try again in a minute.',
      });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new EngineError({ phase: 'internal', code: `ENGINE_HTTP_${res.status}`, message: text.slice(0, 500) || res.statusText });
    }
    const envelope = (await res.json()) as Envelope<T>;
    if (!envelope.ok || envelope.data === undefined) {
      throw new EngineError(envelope.error ?? { phase: 'internal', code: 'ENGINE_EMPTY', message: 'The engine returned no data' });
    }
    return envelope.data;
  }
}
