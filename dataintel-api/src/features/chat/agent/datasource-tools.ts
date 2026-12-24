import { createTool } from '@mastra/core/tools';
import { RequestContext } from '@mastra/core/request-context';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { EngineClient } from '../../engine/engine.client';
import { EngineError, QueryResult } from '../../engine/engine.types';
import { ChatToolCall, TOOL_CALL_RUNNING, TURN_CONTEXT_KEY, TurnContext } from './chat-agent-context';

/** Rows of a result the agent reads back. The rest stay server-side for charts and tables. */
export const PREVIEW_ROWS = 40;
/** Queries one turn may run before the agent has to answer with what it has. */
export const MAX_QUERIES_PER_TURN = 10;

export const TOOL_NAMES = {
  DESCRIBE: 'datasource_describe_tables',
  VALUES: 'datasource_column_values',
  RUN: 'datasource_run_query',
} as const;

type Context = RequestContext<Record<string, unknown>>;

function turnOf(requestContext: unknown): TurnContext {
  const turn = (requestContext as Context | undefined)?.get(TURN_CONTEXT_KEY) as TurnContext | undefined;
  if (!turn) throw new Error('Datasource tools ran outside a chat turn');
  return turn;
}

function refOf(turn: TurnContext) {
  return { tenantId: turn.tenantId, sourceId: turn.datasource.id };
}

/**
 * Records every call and reports it to the stream as it starts and ends — what CDMP's
 * tool-call hooks do for its subagents, done here in one place because there is one agent.
 */
async function tracked<T extends object>(
  turn: TurnContext,
  toolName: string,
  args: Record<string, unknown>,
  body: (call: ChatToolCall) => Promise<T>,
): Promise<T> {
  const call: ChatToolCall = { id: randomUUID(), toolName, status: TOOL_CALL_RUNNING, args };
  turn.toolCalls.push(call);
  turn.onToolCallEvent?.({ id: call.id, toolName, status: TOOL_CALL_RUNNING });
  const started = Date.now();
  try {
    const result = await body(call);
    const failed = 'error' in result;
    call.status = failed ? 'FAILURE' : 'SUCCESS';
    if (failed) call.error = String((result as { error: unknown }).error);
    return result;
  } catch (err) {
    call.status = 'FAILURE';
    call.error = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    call.durationMs = Date.now() - started;
    turn.onToolCallEvent?.({ id: call.id, toolName, status: call.status });
  }
}

/** An engine refusal as the agent reads it: what went wrong and how to fix it. Never thrown. */
function asToolError(err: unknown) {
  if (err instanceof EngineError) {
    return {
      error: err.body.message,
      code: err.body.code,
      phase: err.body.phase,
      ...(err.body.hint ? { hint: err.body.hint } : {}),
      ...(err.body.phase === 'connect' || err.body.code === 'ENGINE_UNREACHABLE'
        ? { note: 'The datasource could not be reached: tell the user it could not be queried right now.' }
        : {}),
    };
  }
  return { error: err instanceof Error ? err.message : String(err) };
}

/** A result as the agent sees it: its id, its shape, and the first rows. */
export function resultForAgent(resultId: string, result: QueryResult) {
  return {
    resultId,
    rowCount: result.rowCount,
    truncated: result.truncated,
    columns: result.columns,
    rows: result.rows.slice(0, PREVIEW_ROWS),
    ...(result.rowCount > PREVIEW_ROWS
      ? { note: `Showing the first ${PREVIEW_ROWS} of ${result.rowCount} rows. Charts and tables you attach by resultId use every row.` }
      : {}),
    ...(result.truncated ? { warning: 'The result hit the row cap: aggregate in SQL rather than reporting a total from these rows.' } : {}),
  };
}

/** A count of nothing: no rows, or one row holding only zeros and blanks. */
function foundNothing(result: QueryResult): boolean {
  return result.rowCount === 0 || (result.rowCount === 1 && Object.values(result.rows[0] ?? {}).every((v) => v === null || Number(v) === 0));
}

const NOT_A_FILTER_VALUE = /^$|^\d{4}-\d{2}|%[YymdHiMcjuvx]|^(year|quarter|month|week|day|hour|minute|second)s?$/i;

/**
 * Text values a query filters on that no value lookup of this turn returned. A guessed
 * value matches nothing, and the zero that follows looks just like a real answer.
 */
export function uncheckedValues(sql: string, seen: Iterable<string>): string[] {
  const known = [...seen].map((v) => v.toLowerCase());
  const literals = [...sql.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'")).filter((v) => !NOT_A_FILTER_VALUE.test(v));
  return [...new Set(literals)].filter((v) => {
    const text = v.replace(/^%+|%+$/g, '').toLowerCase();
    return !known.some((k) => (text === v.toLowerCase() ? k === text : k.includes(text)));
  });
}

function emptyResultWarning(turn: TurnContext, sql: string, result: QueryResult): { warning?: string } {
  if (!foundNothing(result)) return {};
  const unchecked = uncheckedValues(sql, turn.seenValues ?? []);
  if (!unchecked.length) return {};
  return {
    warning:
      `Nothing matched, and these filter values were not looked up: ${unchecked.map((v) => `'${v}'`).join(', ')}. ` +
      `Do not answer "none" yet. For each one the schema does not list among its column's values, call ${TOOL_NAMES.VALUES} ` +
      'with part of the name the user gave, then query again with the values the data really holds.',
  };
}

export function buildDatasourceTools(engine: EngineClient) {
  const describeTables = createTool({
    id: TOOL_NAMES.DESCRIBE,
    description:
      'Columns of the named tables (MySQL) or indices (Elasticsearch): type, keys, foreign keys and, for ' +
      'low-cardinality columns, every value they hold. Call it before querying a table whose columns are not ' +
      'already in the schema you were given. Pass `search` with words from the question to find tables you ' +
      'cannot name yet.',
    inputSchema: z.object({
      tables: z.array(z.string()).max(15).optional().describe('Exact table or index names'),
      search: z.string().optional().describe('Words to find tables by, when the names are unknown'),
    }),
    execute: async ({ tables, search }, { requestContext }) => {
      const turn = turnOf(requestContext);
      return tracked(turn, TOOL_NAMES.DESCRIBE, { tables, search }, async () => {
        try {
          const described = await engine.describe(refOf(turn), tables ?? [], search);
          return {
            tables: described.text,
            ...(described.relationships.length ? { relationships: described.relationships } : {}),
            ...(described.missing.length
              ? { missing: `No table named ${described.missing.join(', ')}. Tables: ${(described.available ?? []).join(', ')}` }
              : {}),
          };
        } catch (err) {
          return asToolError(err);
        }
      });
    },
  });

  const columnValues = createTool({
    id: TOOL_NAMES.VALUES,
    description:
      'The most common values of one column, with how many rows hold each — optionally only values containing ' +
      '`contains`. Use it to match a value the user named ("California", "premium") to how the data writes it ' +
      '("CA", "PREMIUM") before filtering on it.',
    inputSchema: z.object({
      table: z.string().describe('Table or index name'),
      column: z.string().describe('Column or field name'),
      contains: z.string().optional().describe('Only values containing this text (case-insensitive)'),
    }),
    execute: async ({ table, column, contains }, { requestContext }) => {
      const turn = turnOf(requestContext);
      return tracked(turn, TOOL_NAMES.VALUES, { table, column, contains }, async (call) => {
        try {
          const result = await engine.columnValues(refOf(turn), table, column, contains);
          call.executedQuery = result.sql;
          turn.seenValues ??= new Set();
          for (const row of result.rows) if (row.value != null) turn.seenValues.add(String(row.value));
          return { values: result.rows };
        } catch (err) {
          return asToolError(err);
        }
      });
    },
  });

  const runQuery = createTool({
    id: TOOL_NAMES.RUN,
    description:
      'Run ONE read-only SELECT against the datasource and get its rows back with a resultId. MySQL takes MySQL ' +
      'SQL; Elasticsearch takes Elasticsearch SQL. The engine checks every table and column against the schema ' +
      'before running it. Aggregate in SQL (COUNT, SUM, GROUP BY) rather than fetching raw rows to count them. ' +
      'A refused or failing query returns `error` and a `hint`: fix the query and run it again. Every figure in ' +
      'your answer must come from a result of this tool in this turn.',
    inputSchema: z.object({
      query: z.string().min(1).describe('One SELECT statement, no trailing semicolon needed'),
      purpose: z.string().max(200).describe('What this query answers, in a few words'),
    }),
    execute: async ({ query, purpose }, { requestContext }) => {
      const turn = turnOf(requestContext);
      return tracked(turn, TOOL_NAMES.RUN, { query, purpose }, async (call) => {
        if (turn.queryCount >= MAX_QUERIES_PER_TURN) {
          return { error: `This turn has already run ${MAX_QUERIES_PER_TURN} queries. Answer from the results you have.` };
        }
        turn.queryCount++;
        try {
          const result = await engine.runQuery(refOf(turn), query);
          const resultId = `r${turn.results.size + 1}`;
          turn.results.set(resultId, { id: resultId, query: result.sql, purpose, result });
          Object.assign(call, { executedQuery: result.sql, resultId, rowCount: result.rowCount, truncated: result.truncated });
          return { ...resultForAgent(resultId, result), ...emptyResultWarning(turn, result.sql, result) };
        } catch (err) {
          call.executedQuery = query;
          return asToolError(err);
        }
      });
    },
  });

  return {
    [TOOL_NAMES.DESCRIBE]: describeTables,
    [TOOL_NAMES.VALUES]: columnValues,
    [TOOL_NAMES.RUN]: runQuery,
  };
}
