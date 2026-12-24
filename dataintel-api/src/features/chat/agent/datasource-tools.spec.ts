import { RequestContext } from '@mastra/core/request-context';
import { TURN_CONTEXT_KEY, TurnContext } from './chat-agent-context';
import { buildDatasourceTools, uncheckedValues } from './datasource-tools';

describe('uncheckedValues', () => {
  it('names filter values nobody looked up', () => {
    const sql = "SELECT COUNT(*) FROM o WHERE product.keyword = 'Pro' AND status = 'completed' AND ordered_at >= '2025-10-01T00:00:00Z'";
    expect(uncheckedValues(sql, ['completed'])).toEqual(['Pro']);
  });

  it('takes a pattern as checked when a value looked up contains it', () => {
    expect(uncheckedValues("SELECT 1 FROM o WHERE name LIKE 'Electronics Pro%'", ['Electronics Pro 3'])).toEqual([]);
    expect(uncheckedValues("SELECT 1 FROM o WHERE name = 'Electronics Pro'", ['Electronics Pro 3'])).toEqual(['Electronics Pro']);
  });

  it('ignores date formats and units', () => {
    expect(uncheckedValues("SELECT DATE_TRUNC('month', d), DATE_FORMAT(d, '%Y-%m') FROM o WHERE d > '2025-01'", [])).toEqual([]);
  });
});

describe('a query that finds nothing', () => {
  const run = async (rows: Record<string, unknown>[], lookedUp?: string) => {
    const result = (r: Record<string, unknown>[]) => ({ columns: [], rows: r, rowCount: r.length, truncated: false, durationMs: 1, sql: "SELECT COUNT(*) AS n FROM o WHERE product = 'Pro'" });
    const engine = { runQuery: async () => result(rows), columnValues: async () => result([{ value: lookedUp }]) };
    const turn = { tenantId: 1, datasource: { id: 1 }, results: new Map(), toolCalls: [], queryCount: 0 } as unknown as TurnContext;
    const requestContext = new RequestContext();
    requestContext.set(TURN_CONTEXT_KEY, turn);
    const tools = buildDatasourceTools(engine as never);
    if (lookedUp) await tools.datasource_column_values.execute!({ table: 'o', column: 'product' }, { requestContext } as never);
    return (await tools.datasource_run_query.execute!({ query: 'q', purpose: 'p' }, { requestContext } as never)) as { warning?: string };
  };

  it('is not taken as an answer while a filter value is a guess', async () => {
    expect((await run([{ n: 0 }])).warning).toContain("'Pro'");
    expect((await run([])).warning).toContain("'Pro'");
  });

  it('stands once the value was looked up, or when something was found', async () => {
    expect((await run([{ n: 0 }], 'Pro')).warning).toBeUndefined();
    expect((await run([{ n: 4 }])).warning).toBeUndefined();
  });
});
