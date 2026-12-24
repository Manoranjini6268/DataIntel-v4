import { Injectable, Logger } from '@nestjs/common';
import { assembleChartjs, cjsAllTemplateDefs } from 'flint-chart';
import { ResultColumn } from '../../engine/engine.types';
import {
  AgentChartRequest,
  AgentResponse,
  ChatChart,
  ChatKpi,
  ChatMessageContent,
  ChatTable,
  ChatTableColumn,
  PercentUnit,
  StoredResult,
} from './chat-agent-context';

/** Rows a table keeps in the stored answer; the result's full count is shown beside it. */
export const MAX_TABLE_ROWS = 100;
/** Bars, points or slices beyond this make a chart unreadable; the table keeps the rest. */
const MAX_CHART_ROWS = 60;
const MAX_SLICES = 8;
const MIN_CHART_ROWS = 2;
/** A chart derived for a result the agent did not chart stays this small. */
const MAX_DERIVED_CHART_ROWS = 40;
/** Single-row results with at most this many columns read as headline figures. */
const MAX_KPI_COLUMNS = 6;
const NOT_SET = '(not set)';
const OTHER = 'Other';

const PART_TO_WHOLE = new Set(['Pie Chart', 'Doughnut Chart']);
const MEASURE_X = new Set(['Scatter Plot', 'Connected Scatter Plot', 'Bubble Chart', 'Histogram', 'ECDF Plot', 'Strip Plot']);
const BAR_TYPES = new Set(['Bar Chart', 'Grouped Bar Chart', 'Stacked Bar Chart', 'Lollipop Chart']);
const NO_CHART = /\b(no|not|without|don'?t (?:need|want))\s+(?:an?\s+|any\s+|the\s+)?(charts?|graphs?|plots?|visuals?)\b|\btable only\b|\bonly (?:a |the )?table\b/i;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
const YEAR_MONTH = /^\d{4}-\d{2}$/;
const MONTH_START = /^\d{4}-\d{2}-01$/;

/** The chart types Flint can draw for Chart.js — the list the agent picks from. */
export function supportedChartTypes(): string[] {
  return cjsAllTemplateDefs.map((def: { chart: string }) => def.chart);
}

/**
 * Turns the agent's answer into what the client shows — CDMP's
 * `FlintChartCompilerService.toClientResponse`, with one difference that matters for
 * accuracy: the agent's charts and tables name a query result by id and never carry
 * rows, so everything drawn comes from the rows the datasource actually returned.
 */
@Injectable()
export class ChartCompilerService {
  private readonly logger = new Logger(ChartCompilerService.name);
  private readonly chartTypes = new Set(supportedChartTypes());

  toClientContent(response: AgentResponse, results: Map<string, StoredResult>, question = ''): ChatMessageContent {
    const noChart = NO_CHART.test(question);
    const charts: ChatChart[] = [];
    const tables: ChatTable[] = [];
    const kpis: ChatKpi[] = [];
    const tabled = new Set<string>();

    if (!noChart) {
      for (const request of response.charts ?? []) {
        const stored = request && results.get(request.resultId);
        if (!stored) continue;
        const chart = this.compileChart(request, stored);
        if (chart) charts.push(chart);
      }
    }

    for (const request of response.tables ?? []) {
      const stored = request && results.get(request.resultId);
      if (!stored || tabled.has(stored.id)) continue;
      tabled.add(stored.id);
      if (this.isKpiResult(stored)) {
        kpis.push(...this.kpisOf(stored));
        continue;
      }
      tables.push(this.tableOf(stored, request.title, request.columns));
    }

    // A chart is worth seeing as a table too — the client offers both — so a charted
    // result the agent did not table is tabled here.
    for (const chart of charts) {
      const stored = chart.resultId ? results.get(chart.resultId) : undefined;
      if (stored && !tabled.has(stored.id)) {
        tabled.add(stored.id);
        tables.push(this.tableOf(stored, chart.title));
      }
    }

    // An answer the agent attached nothing to still shows the data it was worked out
    // from: the last result with rows becomes figures or a table, and a chart when its
    // shape supports one.
    if (!charts.length && !tables.length && !kpis.length) {
      const last = [...results.values()].reverse().find((r) => r.result.rowCount > 0);
      if (last) {
        if (this.isKpiResult(last)) kpis.push(...this.kpisOf(last));
        else {
          tables.push(this.tableOf(last));
          const derived = noChart ? undefined : this.derivedChart(last);
          if (derived) charts.push(derived);
        }
      }
    }

    // KPIs from single-row results the agent charted but did not table.
    for (const request of response.charts ?? []) {
      const stored = request && results.get(request.resultId);
      if (stored && !tabled.has(stored.id) && this.isKpiResult(stored)) {
        tabled.add(stored.id);
        kpis.push(...this.kpisOf(stored));
      }
    }

    const queries = [...results.values()].map((r) => ({ resultId: r.id, query: r.query, rowCount: r.result.rowCount }));
    const followUps = (response.followUps ?? []).filter((q) => typeof q === 'string' && q.trim()).slice(0, 3);

    return {
      message: (response.message ?? '').trim(),
      ...(charts.length ? { charts } : {}),
      ...(tables.length ? { tables } : {}),
      ...(kpis.length ? { kpis } : {}),
      ...(followUps.length ? { followUps } : {}),
      ...(queries.length ? { queries } : {}),
    };
  }

  compileChart(request: AgentChartRequest, stored: StoredResult): ChatChart | undefined {
    const { result } = stored;
    if (result.rowCount < MIN_CHART_ROWS) return undefined;

    const chartType = this.chartTypeOf(request.chartType);
    const field = (name?: string) => resolveField(name, result.columns);
    let x = field(request.x);
    const ys = (Array.isArray(request.y) ? request.y : request.y ? [request.y] : []).map(field).filter(isDefined);
    let color = field(request.color);

    if (!x || (!ys.length && !MEASURE_X.has(chartType))) {
      this.logger.warn(`Chart on ${stored.id} names fields the result does not have (x=${request.x}, y=${request.y})`);
      return this.derivedChart(stored, request.title);
    }
    if (color && (color === x || ys.includes(color))) color = undefined;

    const types = semanticTypes(result.columns, result.rows);
    let rows = normalizeRows(result.rows, result.columns);
    let encodings: Record<string, unknown>;
    let effectiveType = chartType;

    if (PART_TO_WHOLE.has(chartType)) {
      // The agent writes x/y for every type; a pie's channels are color (slice) and size.
      const [label, measure] = isMeasure(types[x]) ? [ys[0], x] : [x, ys[0]];
      if (!label || !measure) return undefined;
      rows = topSlices(rows, label, measure);
      encodings = { color: { field: label }, size: { field: measure } };
    } else if (MEASURE_X.has(chartType)) {
      encodings = { x: { field: x }, ...(ys[0] ? { y: { field: ys[0] } } : {}), ...(color ? { color: { field: color } } : {}) };
      rows = rows.slice(0, 500);
    } else {
      const horizontal = BAR_TYPES.has(chartType) && isMeasure(types[x]) && ys.length === 1 && !isMeasure(types[ys[0]]);
      const category = horizontal ? ys[0] : x;
      rows = rows.slice(0, MAX_CHART_ROWS).map((row) => (row[category] == null || row[category] === '' ? { ...row, [category]: NOT_SET } : row));
      if (isTemporal(types[category])) {
        rows = [...rows].sort((a, b) => String(a[category]).localeCompare(String(b[category])));
        // Flint turns dates into a numeric axis; the query's own period labels read better.
        types[category] = 'Category';
      }
      if (horizontal) {
        encodings = { x: { field: x }, y: { field: ys[0] }, ...(color ? { color: { field: color } } : {}) };
      } else if (ys.length > 1) {
        // A plain bar sums a list of measures into one series; grouped draws one each.
        if (chartType === 'Bar Chart') effectiveType = 'Grouped Bar Chart';
        encodings = { x: { field: x }, y: ys.map((y) => ({ field: y })) };
      } else if (color && chartType === 'Grouped Bar Chart') {
        encodings = { x: { field: x }, y: { field: ys[0] }, group: { field: color } };
      } else {
        encodings = { x: { field: x }, y: { field: ys[0] }, ...(color ? { color: { field: color } } : {}) };
      }
    }

    try {
      const config = assembleChartjs({
        data: { values: rows },
        semantic_types: types,
        chart_spec: { chartType: effectiveType, encodings },
      } as never) as Record<string, unknown>;
      relabel(config, result.columns);
      if (ys.length && !PART_TO_WHOLE.has(chartType) && !MEASURE_X.has(chartType)) markPercentAxis(config, isMeasure(types[x]) ? [x] : ys, types, rows);
      const spec = { chartType: request.chartType, x, ...(ys.length ? { y: ys.length === 1 ? ys[0] : ys } : {}), ...(color ? { color } : {}) };
      return { title: request.title, chartType: effectiveType, config: stripPrivate(config), resultId: stored.id, spec };
    } catch (err) {
      this.logger.warn(`Flint could not draw ${effectiveType} for ${stored.id}: ${err}`);
      return undefined;
    }
  }

  /** A chart for a result whose shape supports one: a label or period and a measure. */
  derivedChart(stored: StoredResult, title?: string): ChatChart | undefined {
    const { result } = stored;
    if (result.rowCount < MIN_CHART_ROWS || result.rowCount > MAX_DERIVED_CHART_ROWS) return undefined;
    const types = semanticTypes(result.columns, result.rows);
    const label = result.columns.find((c) => !isMeasure(types[c.name]) && types[c.name] !== 'ID');
    const measures = result.columns.filter((c) => isMeasure(types[c.name]) && c.name !== label?.name);
    if (!label || !measures.length) return undefined;
    const temporal = isTemporal(types[label.name]);
    return this.compileChart(
      {
        resultId: stored.id,
        chartType: temporal ? 'Line Chart' : 'Bar Chart',
        title,
        ...(temporal ? { x: label.name, y: measures.slice(0, 3).map((m) => m.name) } : { x: measures[0].name, y: label.name }),
      },
      stored,
    );
  }

  tableOf(stored: StoredResult, title?: string, only?: string[]): ChatTable {
    const { result } = stored;
    const types = semanticTypes(result.columns, result.rows);
    const picked = (only ?? []).map((name) => resolveField(name, result.columns)).filter(isDefined);
    const fields = picked.length ? picked : result.columns.map((c) => c.name);
    const columns: ChatTableColumn[] = fields.map((name) => ({ field: name, header: humanize(name), semanticType: types[name], ...percentUnit(name, types[name], result.rows) }));
    const rows = normalizeRows(result.rows.slice(0, MAX_TABLE_ROWS), result.columns).map((row) =>
      Object.fromEntries(fields.map((f) => [f, row[f]])),
    );
    return {
      ...(title ? { title } : {}),
      columns,
      rows,
      ...(result.rowCount > rows.length ? { totalRows: result.rowCount } : {}),
      ...(result.truncated ? { truncated: true } : {}),
      resultId: stored.id,
    };
  }

  private isKpiResult(stored: StoredResult): boolean {
    const { result } = stored;
    return result.rowCount === 1 && result.columns.length <= MAX_KPI_COLUMNS;
  }

  private kpisOf(stored: StoredResult): ChatKpi[] {
    const types = semanticTypes(stored.result.columns, stored.result.rows);
    const row = normalizeRows(stored.result.rows, stored.result.columns)[0] ?? {};
    return stored.result.columns.map((column) => ({
      field: column.name,
      label: humanize(column.name),
      value: row[column.name],
      semanticType: types[column.name],
      ...percentUnit(column.name, types[column.name], stored.result.rows),
    }));
  }

  private chartTypeOf(requested?: string): string {
    if (requested && this.chartTypes.has(requested)) return requested;
    const loose = (requested ?? '').toLowerCase();
    const match = [...this.chartTypes].find((type) => type.toLowerCase() === loose || type.toLowerCase().startsWith(loose));
    if (match) return match;
    if (/pie/.test(loose)) return 'Pie Chart';
    if (/donut|doughnut/.test(loose)) return 'Doughnut Chart';
    if (/line|trend/.test(loose)) return 'Line Chart';
    if (/area/.test(loose)) return 'Area Chart';
    if (/scatter/.test(loose)) return 'Scatter Plot';
    if (/stack/.test(loose)) return 'Stacked Bar Chart';
    return 'Bar Chart';
  }
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/** A field name as the agent wrote it, matched to the result's own column name. */
export function resolveField(name: string | undefined, columns: ResultColumn[]): string | undefined {
  if (!name) return undefined;
  const exact = columns.find((c) => c.name === name);
  if (exact) return exact.name;
  const loose = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return columns.find((c) => c.name.toLowerCase().replace(/[^a-z0-9]/g, '') === loose)?.name;
}

const MEASURE_TYPES = new Set(['Quantity', 'Count', 'Amount', 'Price', 'Percentage', 'Number', 'Profit', 'Score', 'Duration', 'PercentageChange']);
const TEMPORAL_TYPES = new Set(['Date', 'DateTime', 'YearMonth', 'Year', 'Timestamp', 'YearQuarter', 'YearWeek', 'Month']);

function isMeasure(type?: string): boolean {
  return Boolean(type && MEASURE_TYPES.has(type));
}

function isTemporal(type?: string): boolean {
  return Boolean(type && TEMPORAL_TYPES.has(type));
}

/**
 * A Flint semantic type per column, from its type, its name and its values — what
 * drives number formatting on axes and in table cells.
 */
export function semanticTypes(columns: ResultColumn[], rows: Record<string, unknown>[]): Record<string, string> {
  const types: Record<string, string> = {};
  for (const column of columns) {
    const name = column.name.toLowerCase();
    const sample = rows.slice(0, 50).map((row) => row[column.name]).filter((v) => v !== null && v !== undefined && v !== '');
    const numeric = column.type === 'number' || (sample.length > 0 && sample.every((v) => typeof v === 'number'));

    if (numeric) {
      if (/(^|_)(id|uuid)$/.test(name)) types[column.name] = 'ID';
      else if (/(^|_)year$/.test(name) && sample.every((v) => Number.isInteger(v) && (v as number) >= 1900 && (v as number) <= 2200)) types[column.name] = 'Year';
      else if (/(percent|pct|ratio|rate|share)/.test(name)) types[column.name] = 'Percentage';
      else if (/(count|num_|number|qty|quantity|orders|customers|users|total_items|units)/.test(name)) types[column.name] = 'Count';
      else if (/(price|amount|revenue|sales|spend|spent|cost|total|value|income|profit|balance|salary|fee)/.test(name)) types[column.name] = 'Amount';
      else types[column.name] = 'Quantity';
      continue;
    }

    const strings = sample.map(String);
    if (column.type === 'date' || (strings.length && strings.every((v) => DATE_ONLY.test(v) || ISO_DATETIME.test(v)))) {
      types[column.name] = strings.every((v) => DATE_ONLY.test(v) || /T00:00:00(\.0+)?Z?$/.test(v)) ? 'Date' : 'DateTime';
    } else if (strings.length && strings.every((v) => YEAR_MONTH.test(v))) {
      types[column.name] = 'YearMonth';
    } else if (column.type === 'boolean') {
      types[column.name] = 'Boolean';
    } else if (/(^|_)(id|uuid)$/.test(name)) {
      types[column.name] = 'ID';
    } else if (/country/.test(name)) {
      types[column.name] = 'Country';
    } else if (/(^|_)state$/.test(name)) {
      types[column.name] = 'State';
    } else if (/city/.test(name)) {
      types[column.name] = 'City';
    } else if (/status/.test(name)) {
      types[column.name] = 'Status';
    } else if (/name|title/.test(name)) {
      types[column.name] = 'Name';
    } else {
      types[column.name] = 'Category';
    }
  }
  return types;
}

/**
 * Dates as the reader expects them: a midnight timestamp is the date alone, and ES's
 * ISO strings lose their milliseconds and zone. A "month" column of month starts is
 * written "2026-03", as MySQL's own month buckets are. Numbers stay numbers.
 */
export function normalizeRows(rows: Record<string, unknown>[], columns: ResultColumn[]): Record<string, unknown>[] {
  const dateColumns = columns.filter((c) => c.type === 'date').map((c) => c.name);
  const normalized = rows.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    for (const [key, value] of Object.entries(copy)) {
      if (typeof value === 'string') {
        const match = ISO_DATETIME.exec(value);
        if (match && (dateColumns.includes(key) || match[3] !== undefined || value.includes('T'))) {
          copy[key] = /^00:00(:00)?$/.test(match[2]) ? match[1] : `${match[1]} ${match[2].slice(0, 5)}`;
        }
      } else if (typeof value === 'bigint') {
        copy[key] = Number(value);
      }
    }
    return copy;
  });
  for (const { name } of columns) {
    if (!/month/i.test(name) || !normalized.every((row) => row[name] == null || MONTH_START.test(String(row[name])))) continue;
    for (const row of normalized) if (row[name] != null) row[name] = String(row[name]).slice(0, 7);
  }
  return normalized;
}

/** The largest slices, with the rest summed into one "Other" slice. */
function topSlices(rows: Record<string, unknown>[], label: string, measure: string): Record<string, unknown>[] {
  const cleaned = rows
    .map((row) => ({ [label]: row[label] == null || row[label] === '' ? NOT_SET : row[label], [measure]: Number(row[measure]) || 0 }))
    .sort((a, b) => (b[measure] as number) - (a[measure] as number));
  if (cleaned.length <= MAX_SLICES) return cleaned;
  const kept = cleaned.slice(0, MAX_SLICES - 1);
  const rest = cleaned.slice(MAX_SLICES - 1).reduce((sum, row) => sum + (row[measure] as number), 0);
  return [...kept, { [label]: OTHER, [measure]: rest }];
}

/** "total_revenue" → "Total revenue". */
export function humanize(field: string): string {
  const words = field
    .replace(/^.*\./, (prefix) => (prefix.length > 1 ? '' : prefix))
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/ (pct|percent|percentage)$/, ' (%)');
  return words ? words[0].toUpperCase() + words.slice(1) : field;
}

/** Whether a percentage column counts to 1 or to 100, judged from the whole column: 0.5 alone could be either. */
export function percentUnit(name: string, type: string | undefined, rows: Record<string, unknown>[]): { unit?: PercentUnit } {
  if (type !== 'Percentage') return {};
  if (/percent|pct/i.test(name)) return { unit: 'percent' };
  return { unit: rows.every((row) => Math.abs(Number(row[name]) || 0) <= 1) ? 'fraction' : 'percent' };
}

/** Tells the client that the value axis holds percentages, when every measure on it does. */
function markPercentAxis(config: Record<string, unknown>, measures: string[], types: Record<string, string>, rows: Record<string, unknown>[]): void {
  const units = new Set(measures.map((m) => percentUnit(m, types[m], rows).unit));
  const [unit] = units;
  const options = config['options'] as { indexAxis?: string; scales?: Record<string, Record<string, unknown>> } | undefined;
  const axis = options?.scales?.[options.indexAxis === 'y' ? 'x' : 'y'];
  if (units.size === 1 && unit && axis) axis['unit'] = unit;
}

/** Series names and axis titles as headers rather than column names. */
function relabel(config: Record<string, unknown>, columns: ResultColumn[]): void {
  const names = new Map(columns.map((c) => [c.name, humanize(c.name)]));
  const data = config['data'] as { datasets?: { label?: string }[] } | undefined;
  const datasets = data?.datasets ?? [];
  for (const dataset of datasets) {
    if (dataset.label && names.has(dataset.label)) dataset.label = names.get(dataset.label);
  }
  const scales = (config['options'] as { scales?: Record<string, { title?: { text?: string } }> } | undefined)?.scales ?? {};
  for (const scale of Object.values(scales)) {
    const text = scale?.title?.text;
    if (typeof text !== 'string') continue;
    if (names.has(text)) scale.title!.text = names.get(text);
    // Several measures share one axis under flint's internal name: title it by theirs.
    else if (text.startsWith('__flint')) scale.title!.text = datasets.map((d) => d.label).filter(Boolean).join(' / ');
  }
  splitAxes(config);
}

/** Two series whose sizes differ by more than this share no axis: the smaller one would read as flat. */
const AXIS_SPLIT_RATIO = 20;

/**
 * Two measures of very different size — orders in the hundreds, revenue in the
 * hundred-thousands — drawn on one axis flatten the smaller to a line along zero. The
 * smaller one moves to a second axis on the right, titled with its own name.
 */
function splitAxes(config: Record<string, unknown>): void {
  if (!['bar', 'line'].includes(String(config['type']))) return;
  const options = (config['options'] ??= {}) as { indexAxis?: string; scales?: Record<string, Record<string, unknown>> };
  if (options.indexAxis === 'y') return;
  const datasets = ((config['data'] as { datasets?: Record<string, unknown>[] })?.datasets ?? []) as {
    label?: string;
    data?: unknown[];
    yAxisID?: string;
  }[];
  if (datasets.length !== 2) return;
  const peak = (d: { data?: unknown[] }) =>
    Math.max(0, ...(d.data ?? []).map((v) => Math.abs(Number(typeof v === 'object' && v ? (v as { y?: unknown }).y : v)) || 0));
  const [a, b] = datasets.map(peak);
  if (!a || !b || Math.max(a, b) / Math.min(a, b) < AXIS_SPLIT_RATIO) return;
  const [large, small] = a >= b ? datasets : [datasets[1], datasets[0]];
  small.yAxisID = 'y1';
  const scales = (options.scales ??= {});
  const y = (scales['y'] ??= {});
  y['title'] = { ...((y['title'] as object) ?? {}), display: true, text: large.label };
  scales['y1'] = {
    position: 'right',
    beginAtZero: true,
    grid: { drawOnChartArea: false },
    title: { display: true, text: small.label },
    ticks: (y['ticks'] as object) ?? {},
  };
}

/** Flint's own bookkeeping (`_width`, `_pivot`…) is not Chart.js configuration. */
function stripPrivate(config: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(config).filter(([key]) => !key.startsWith('_')));
}
