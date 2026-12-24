import { ChartCompilerService, humanize, normalizeRows, percentUnit, semanticTypes } from './chart-compiler.service';
import { StoredResult } from './chat-agent-context';

function stored(id: string, columns: [string, 'number' | 'string' | 'date'][], rows: Record<string, unknown>[]): StoredResult {
  return {
    id,
    query: 'SELECT …',
    result: { columns: columns.map(([name, type]) => ({ name, type })), rows, rowCount: rows.length, truncated: false, durationMs: 1, sql: 'SELECT …' },
  };
}

const byCountry = stored('r1', [['country', 'string'], ['revenue', 'number']], [
  { country: 'DE', revenue: 300 },
  { country: 'US', revenue: 500 },
  { country: 'FR', revenue: 100 },
]);

describe('ChartCompilerService', () => {
  const compiler = new ChartCompilerService();

  it('draws a chart from the stored rows, never from the agent', () => {
    const content = compiler.toClientContent(
      { message: 'Revenue by country', charts: [{ resultId: 'r1', chartType: 'Bar Chart', x: 'country', y: 'revenue' }] },
      new Map([['r1', byCountry]]),
    );
    const data = content.charts?.[0].config['data'] as { labels: string[]; datasets: { data: number[]; label: string }[] };
    expect(data.labels).toEqual(['DE', 'US', 'FR']);
    expect(data.datasets[0].data).toEqual([300, 500, 100]);
    expect(data.datasets[0].label).toBe('Revenue');
    // A charted result is tabled too, so the client can toggle.
    expect(content.tables?.[0].rows).toHaveLength(3);
  });

  it('ignores a chart that names a result this turn did not produce, and shows the real one instead', () => {
    const content = compiler.toClientContent(
      { message: 'x', charts: [{ resultId: 'r9', chartType: 'Bar Chart', x: 'a', y: 'b' }] },
      new Map([['r1', byCountry]]),
    );
    expect(content.charts?.every((chart) => chart.resultId === 'r1')).toBe(true);
    expect(content.tables?.[0].resultId).toBe('r1');
  });

  it('maps x/y onto a pie\'s slice and size channels', () => {
    const content = compiler.toClientContent(
      { message: 'Share', charts: [{ resultId: 'r1', chartType: 'Pie Chart', x: 'country', y: 'revenue' }] },
      new Map([['r1', byCountry]]),
    );
    expect(content.charts?.[0].config['type']).toBe('pie');
  });

  it('turns a single-row result into headline figures', () => {
    const total = stored('r1', [['total_orders', 'number']], [{ total_orders: 1284 }]);
    const content = compiler.toClientContent({ message: '1,284 orders', tables: [{ resultId: 'r1' }] }, new Map([['r1', total]]));
    expect(content.kpis).toEqual([{ field: 'total_orders', label: 'Total orders', value: 1284, semanticType: 'Count' }]);
    expect(content.tables).toBeUndefined();
  });

  it('respects "no chart" in the question', () => {
    const content = compiler.toClientContent(
      { message: 'x', charts: [{ resultId: 'r1', chartType: 'Bar Chart', x: 'country', y: 'revenue' }] },
      new Map([['r1', byCountry]]),
      'revenue by country as a table, no chart',
    );
    expect(content.charts).toBeUndefined();
  });

  it('draws a trend when the agent attached nothing', () => {
    const trend = stored('r1', [['month', 'string'], ['orders', 'number']], [
      { month: '2026-03', orders: 4 },
      { month: '2026-01', orders: 2 },
      { month: '2026-02', orders: 3 },
    ]);
    const content = compiler.toClientContent({ message: 'Orders by month' }, new Map([['r1', trend]]));
    expect(content.charts?.[0].chartType).toBe('Line Chart');
    expect((content.charts?.[0].config['data'] as { labels: string[] }).labels).toEqual(['2026-01', '2026-02', '2026-03']);
  });

  it('draws several measures as one series each, not their sum', () => {
    const two = stored('r1', [['month', 'string'], ['orders', 'number'], ['revenue', 'number']], [
      { month: '2026-01', orders: 2, revenue: 20 },
      { month: '2026-02', orders: 3, revenue: 30 },
    ]);
    const content = compiler.toClientContent(
      { message: 'x', charts: [{ resultId: 'r1', chartType: 'Bar Chart', x: 'month', y: ['orders', 'revenue'] }] },
      new Map([['r1', two]]),
    );
    expect((content.charts?.[0].config['data'] as { datasets: unknown[] }).datasets).toHaveLength(2);
  });
});

describe('helpers', () => {
  it('humanizes field names', () => {
    expect(humanize('total_revenue')).toBe('Total revenue');
    expect(humanize('orderCount')).toBe('Order count');
    expect(humanize('return_rate_pct')).toBe('Return rate (%)');
  });

  it('writes a month bucket as its month, and leaves other dates whole', () => {
    const rows = [
      { month: '2026-01-01T00:00:00.000Z', started: '2026-01-01T00:00:00.000Z' },
      { month: '2026-02-01T00:00:00.000Z', started: '2026-02-01T00:00:00.000Z' },
    ];
    const columns = [{ name: 'month', type: 'date' as const }, { name: 'started', type: 'date' as const }];
    expect(normalizeRows(rows, columns)).toEqual([
      { month: '2026-01', started: '2026-01-01' },
      { month: '2026-02', started: '2026-02-01' },
    ]);
  });

  it('reads a percentage by its whole column', () => {
    expect(percentUnit('return_rate', 'Percentage', [{ return_rate: 0.12 }, { return_rate: null }])).toEqual({ unit: 'fraction' });
    expect(percentUnit('return_rate', 'Percentage', [{ return_rate: 0.5 }, { return_rate: 12 }])).toEqual({ unit: 'percent' });
    expect(percentUnit('return_pct', 'Percentage', [{ return_pct: 0.5 }])).toEqual({ unit: 'percent' });
    expect(percentUnit('revenue', 'Amount', [{ revenue: 0.5 }])).toEqual({});
  });

  it('infers semantic types', () => {
    const types = semanticTypes(
      [
        { name: 'month', type: 'string' },
        { name: 'revenue', type: 'number' },
        { name: 'order_count', type: 'number' },
      ],
      [{ month: '2026-01', revenue: 1, order_count: 2 }],
    );
    expect(types).toEqual({ month: 'YearMonth', revenue: 'Amount', order_count: 'Count' });
  });
});

describe('percentages on a chart', () => {
  const rates = stored('r1', [['country', 'string'], ['return_rate', 'number'], ['orders', 'number']], [
    { country: 'IN', return_rate: 0.127, orders: 411 },
    { country: 'US', return_rate: 0.098, orders: 387 },
  ]);
  const scales = (x: string, y: string) =>
    (new ChartCompilerService().compileChart({ resultId: 'r1', chartType: 'Bar Chart', x, y }, rates)!.config['options'] as { scales: Record<string, { unit?: string }> }).scales;

  it('marks the value axis, whichever way the bars run', () => {
    expect(scales('country', 'return_rate')['y'].unit).toBe('fraction');
    expect(scales('return_rate', 'country')['x'].unit).toBe('fraction');
    expect(scales('country', 'orders')['y'].unit).toBeUndefined();
  });
});

describe('measures of different size', () => {
  it('puts the smaller measure on its own axis and titles both by name', () => {
    const compiler = new ChartCompilerService();
    const monthly = stored('r1', [['month', 'string'], ['orders', 'number'], ['revenue', 'number']], [
      { month: '2026-01', orders: 120, revenue: 58000 },
      { month: '2026-02', orders: 98, revenue: 47000 },
    ]);
    const content = compiler.toClientContent(
      { message: 'x', charts: [{ resultId: 'r1', chartType: 'Line Chart', x: 'month', y: ['orders', 'revenue'] }] },
      new Map([['r1', monthly]]),
    );
    const config = content.charts![0].config as {
      data: { datasets: { label: string; yAxisID?: string }[] };
      options: { scales: Record<string, { title?: { text?: string } }> };
    };
    expect(config.data.datasets.find((d) => d.label === 'Orders')?.yAxisID).toBe('y1');
    expect(config.options.scales['y'].title?.text).toBe('Revenue');
    expect(config.options.scales['y1'].title?.text).toBe('Orders');
    expect(JSON.stringify(config)).not.toContain('__flint');
  });
});

describe('chart spec (pinning)', () => {
  it('records what a chart was drawn from, and draws it again from fresh rows', () => {
    const compiler = new ChartCompilerService();
    const first = compiler.compileChart({ resultId: 'r1', chartType: 'Bar Chart', x: 'country', y: 'revenue', title: 'Rev' }, byCountry)!;
    expect(first.spec).toEqual({ chartType: 'Bar Chart', x: 'country', y: 'revenue' });

    const later = stored('pin1', [['country', 'string'], ['revenue', 'number']], [
      { country: 'DE', revenue: 900 },
      { country: 'IN', revenue: 50 },
    ]);
    const again = compiler.compileChart({ resultId: later.id, title: 'Rev', ...first.spec! }, later)!;
    expect(again.chartType).toBe(first.chartType);
    expect((again.config['data'] as { labels: string[] }).labels).toEqual(['DE', 'IN']);
  });

  it('records the fields a derived chart chose', () => {
    const compiler = new ChartCompilerService();
    const trend = stored('r1', [['month', 'string'], ['orders', 'number']], [
      { month: '2026-01', orders: 2 },
      { month: '2026-02', orders: 3 },
    ]);
    expect(compiler.derivedChart(trend)?.spec).toEqual({ chartType: 'Line Chart', x: 'month', y: 'orders' });
  });
});
