import { Chart, type ChartConfiguration, type Plugin } from 'chart.js';
import { formatPercent, type PercentUnit } from '@core/format';

/** The page's colours, read when a chart is drawn so it follows the theme. */
export interface ChartColors {
  series: string[];
  surface: string;
  text: string;
  muted: string;
  grid: string;
  raised: string;
  border: string;
  font: string;
}

export function chartColors(element: Element): ChartColors {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    series: read('--di-series').split(',').map((c) => c.trim()),
    surface: read('--di-surface'),
    text: read('--di-text'),
    muted: read('--di-muted'),
    grid: read('--di-border'),
    raised: read('--di-raised'),
    border: read('--di-border-strong'),
    font: read('--di-font'),
  };
}

const MAX_TICK_LABEL = 22;
const YEAR_MONTH = /^(\d{4})-(\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 });
/** A ring and its legend read as one thing up to about this wide. */
const ROUND_WIDTH = 460;
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/** A category as people write it: "2026-03" is "Mar 2026". */
export function categoryLabel(value: unknown): string {
  const text = String(value ?? '');
  const month = YEAR_MONTH.exec(text);
  return month && MONTHS[+month[2] - 1] ? `${MONTHS[+month[2] - 1]} ${month[1]}` : text;
}

/** The same on an axis: the month alone, with its year under the first one and each January. */
function tickLabel(value: unknown, first: boolean): string | string[] {
  const month = YEAR_MONTH.exec(String(value ?? ''));
  if (!month || !MONTHS[+month[2] - 1]) {
    const text = String(value ?? '');
    return text.length > MAX_TICK_LABEL ? `${text.slice(0, MAX_TICK_LABEL - 1)}…` : text;
  }
  return first || month[2] === '01' ? [MONTHS[+month[2] - 1], month[1]] : MONTHS[+month[2] - 1];
}

/**
 * The chart's last month when it was not over yet as the query ran. Its total is only part
 * of a month, and drawn like the others it would read as a fall.
 */
export function unfinishedMonth(config: { type?: unknown; data?: { labels?: unknown[] } }, asOf: string | null | undefined): string | null {
  const last = config.data?.labels?.at(-1);
  if (!asOf || typeof last !== 'string' || !['line', 'bar'].includes(String(config.type))) return null;
  const at = new Date(asOf);
  return last === `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}` ? categoryLabel(last) : null;
}

const short = (value: number) => (Math.abs(value) >= 10_000 ? compact.format(value) : Math.abs(value) >= 100 ? number.format(value) : value.toLocaleString(undefined, { maximumFractionDigits: 2 }));

/** Prints figures on the marks themselves: every bar's at its tip, or a line's peak. */
export const directLabels: Plugin = {
  id: 'directLabels',
  afterDatasetsDraw(chart: Chart, _args, options: { mode?: 'tips' | 'peak'; color?: string; surface?: string; font?: string; unit?: PercentUnit }) {
    if (!options.mode) return;
    const figure = (value: number) => (options.unit ? formatPercent(value, options.unit) : short(value));
    const values = chart.data.datasets[0].data as number[];
    const { ctx, chartArea } = chart;
    const marks = chart.getDatasetMeta(0).data;
    ctx.save();
    ctx.fillStyle = options.color!;
    ctx.font = `500 12px ${options.font}`;
    if (options.mode === 'tips') {
      ctx.textBaseline = 'middle';
      marks.forEach((mark, i) => typeof values[i] === 'number' && ctx.fillText(figure(values[i]), mark.x + 8, mark.y));
    } else {
      const peak = values.reduce((best, v, i) => (v > values[best] ? i : best), 0);
      const { x, y } = marks[peak];
      ctx.textAlign = x < chartArea.left + 30 ? 'left' : x > chartArea.right - 30 ? 'right' : 'center';
      ctx.fillText(figure(values[peak]), x, y - 12);
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fillStyle = String(chart.data.datasets[0].borderColor);
      ctx.strokeStyle = options.surface!;
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  },
};

/** A thin line at the hovered point of a line chart, so every series is read at one place. */
export const crosshair: Plugin = {
  id: 'crosshair',
  afterDatasetsDraw(chart: Chart, _args, options: { color?: string }) {
    const active = chart.tooltip?.getActiveElements()[0];
    if (!active || !options.color || (chart.config as ChartConfiguration).type !== 'line') return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.strokeStyle = options.color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(active.element.x, chartArea.top);
    ctx.lineTo(active.element.x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

/**
 * Dresses a config the API compiled in the page's own colours, type and marks. The
 * data and the chart's form are left as they came.
 */
export function applyTheme(config: ChartConfiguration, c: ChartColors, fill: boolean, unfinished: boolean): void {
  const type = String(config.type);
  const options = (config.options ??= {}) as Record<string, any>;
  const datasets = (config.data?.datasets ?? []) as Record<string, any>[];
  const labels = (config.data?.labels ?? []) as unknown[];
  const horizontal = options['indexAxis'] === 'y';
  const round = type === 'pie' || type === 'doughnut' || type === 'polarArea';

  Object.assign(options, { responsive: true, maintainAspectRatio: false, animation: { duration: 240 }, color: c.muted, font: { family: c.font, size: 12 } });
  recolor(datasets, c.series, type === 'line' || type === 'radar');

  const last = labels.length - 1;
  const single = datasets.length === 1 && (datasets[0]['data'] ?? []).every((v: unknown) => v === null || typeof v === 'number');
  const tips = type === 'bar' && horizontal && single;
  const stacked = Object.values(options['scales'] ?? {}).some((s: any) => s?.stacked);
  for (const d of datasets) {
    const kind = String(d['type'] ?? type);
    if (kind === 'bar' && !Array.isArray(d['data']?.[0])) {
      // Rounded at the value end only, with a sliver of surface between stacked parts.
      Object.assign(d, { borderColor: c.surface, borderWidth: stacked ? 1.5 : 0, borderRadius: stacked ? 0 : 4, maxBarThickness: horizontal ? 20 : 40, categoryPercentage: 0.8, barPercentage: 0.9 });
      if (unfinished && typeof d['backgroundColor'] === 'string') {
        const color = d['backgroundColor'];
        d['backgroundColor'] = labels.map((_, i) => (i === last ? `${color}66` : color));
      }
    } else if (kind === 'line') {
      const points = (d['data'] ?? []).length;
      Object.assign(d, { borderWidth: d['showLine'] === false ? 0 : 2, pointRadius: points === 1 ? 4 : 0, pointHoverRadius: 5, pointHitRadius: 12, pointHoverBorderWidth: 2, pointHoverBorderColor: c.surface, pointBackgroundColor: d['borderColor'], borderJoinStyle: 'round' });
      if (unfinished) d['segment'] = { borderDash: (ctx: { p1DataIndex: number }) => (ctx.p1DataIndex === last ? [4, 4] : undefined) };
    } else if (kind === 'scatter' && !d['showLine']) {
      Object.assign(d, { pointRadius: 4, pointHoverRadius: 6, borderColor: c.surface, borderWidth: 1 });
    } else if (round) {
      Object.assign(d, { borderColor: c.surface, borderWidth: 2, hoverBorderColor: c.surface });
    }
  }
  if (type === 'doughnut') options['cutout'] = '64%';

  const categorical = type === 'bar' || type === 'line';
  if (categorical) options['interaction'] = { mode: 'index', axis: horizontal ? 'y' : 'x', intersect: false };

  // The API marks a value axis that holds percentages.
  const unit: PercentUnit | undefined = categorical ? options['scales']?.[horizontal ? 'x' : 'y']?.unit : undefined;
  const twoMeasures = !!options['scales']?.['y1'];
  for (const [id, scale] of Object.entries((options['scales'] ?? {}) as Record<string, any>)) {
    const isCategory = categorical && id === (horizontal ? 'y' : 'x');
    scale.border = { display: false };
    scale.grid = { ...(scale.grid ?? {}), color: c.grid, drawTicks: false, ...(isCategory ? { display: false } : {}) };
    scale.ticks = { ...(scale.ticks ?? {}), color: c.muted, font: { family: c.font, size: 12 }, padding: 8 };
    // Months and names explain themselves, and one measure is named by the chart's title or legend.
    const title = { ...(scale.title ?? {}), color: c.muted, font: { family: c.font, size: 12 } };
    scale.title = { ...title, display: !!title.display && (!categorical || (twoMeasures && !isCategory)) };
    if (isCategory) {
      // In a fixed-size cell every label cannot always fit; Chart.js skips some instead of overlapping.
      Object.assign(scale.ticks, { autoSkip: !horizontal || fill, maxRotation: 0, autoSkipPadding: 14 });
      scale.ticks.callback = function (this: any, value: number | string, index: number) {
        return tickLabel(this.getLabelForValue(Number(value)) ?? value, index === 0 && !horizontal);
      };
    } else if (categorical && scale.type !== 'logarithmic') {
      scale.ticks.maxTicksLimit = 6;
      scale.ticks.callback = (value: number | string) => (typeof value !== 'number' ? value : unit ? formatPercent(value, unit) : short(value));
      if (tips) scale.display = false; // each bar carries its own figure
    }
  }

  const plugins = (options['plugins'] ??= {});
  const many = round ? labels.length > 1 : datasets.length > 1;
  plugins.legend = {
    ...(plugins.legend ?? {}),
    display: many && plugins.legend?.display !== false,
    position: round ? 'right' : 'top',
    align: round ? 'center' : 'start',
    labels: { ...(plugins.legend?.labels ?? {}), color: c.text, font: { family: c.font, size: 13 }, usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 8, boxHeight: 8, padding: 14 },
  };
  if (round) {
    // The share sits next to its name, and the legend next to its ring.
    plugins.legend.labels.generateLabels = (chart: Chart) => {
      const values = (chart.data.datasets[0].data as unknown[]).map((v) => Number(v) || 0);
      const total = values.reduce((sum, v) => sum + v, 0);
      const items = Chart.overrides.doughnut.plugins.legend.labels.generateLabels(chart);
      return items.map((item) => ({ ...item, text: total ? `${item.text}  ${percent.format(values[item.index ?? 0] / total)}` : item.text }));
    };
    options['layout'] = { padding: ({ chart }: { chart: Chart }) => ({ left: Math.max(0, (chart.width - ROUND_WIDTH) / 2), right: Math.max(0, (chart.width - ROUND_WIDTH) / 2), top: 6, bottom: 6 }) };
  } else if (many) {
    // Empty, only to keep the legend clear of the top axis figure.
    plugins.subtitle = { display: true, text: ' ', weight: 500, font: { size: 4 }, padding: 3 };
  }
  plugins.tooltip = {
    ...(plugins.tooltip ?? {}),
    backgroundColor: c.raised, titleColor: c.text, bodyColor: c.text, footerColor: c.muted, borderColor: c.border, borderWidth: 1, cornerRadius: 8, padding: 10,
    titleFont: { family: c.font, size: 12, weight: 600 }, bodyFont: { family: c.font, size: 12 }, usePointStyle: true, boxPadding: 5,
    callbacks: {
      ...(plugins.tooltip?.callbacks ?? {}),
      ...(categorical ? { title: (items: { label: string }[]) => categoryLabel(items[0]?.label) } : {}),
      ...(unit ? { label: (item: any) => ` ${item.dataset.label ?? ''}: ${formatPercent(Number(item.raw), unit)}` } : {}),
      // The swatch would otherwise take the surface-coloured gap around a bar or slice.
      labelColor: (item: any) => {
        const own = item.dataset.backgroundColor;
        const mark = Array.isArray(own) ? own[item.dataIndex % own.length] : own;
        const color = item.dataset.borderColor && item.dataset.borderColor !== c.surface ? item.dataset.borderColor : mark;
        return { backgroundColor: color, borderColor: color };
      },
    },
  };
  plugins.crosshair = { color: c.border };
  const peak = type === 'line' && single && labels.length > 2;
  plugins.directLabels = { mode: tips ? 'tips' : peak ? 'peak' : undefined, color: c.text, surface: c.surface, font: c.font, unit };
  if (tips) options['layout'] = { padding: { right: 56 } };
  if (peak) options['layout'] = { padding: { top: 22, right: 8 } };
}

/**
 * Swaps the compiler's stock colours for the page's, in order of appearance. More colours
 * than there are series slots means a scale (a heatmap) or too many categories: those keep
 * the colours they came with, since repeating a colour would name two things alike.
 */
function recolor(datasets: Record<string, any>[], series: string[], translucentFills: boolean): void {
  const keys = ['borderColor', 'backgroundColor', 'pointBackgroundColor', 'pointBorderColor'];
  const slots = new Map<string, string>();
  const visit = (change: (color: string, key: string) => string) => {
    for (const d of datasets) {
      for (const key of keys) {
        const value = d[key];
        if (Array.isArray(value)) d[key] = value.map((v) => (typeof v === 'string' ? change(v, key) : v));
        else if (typeof value === 'string') d[key] = change(value, key);
      }
    }
  };
  visit((color) => {
    const rgb = rgbOf(color);
    if (rgb && !slots.has(rgb.key)) slots.set(rgb.key, series[slots.size]);
    return color;
  });
  if (slots.size > series.length) return;
  visit((color, key) => {
    const rgb = rgbOf(color);
    if (!rgb) return color;
    const slot = slots.get(rgb.key)!;
    return translucentFills && key === 'backgroundColor' && rgb.alpha < 1 ? `${slot}26` : slot;
  });
}

function rgbOf(color: string): { key: string; alpha: number } | null {
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { key: `${n >> 16},${(n >> 8) & 255},${n & 255}`, alpha: hex[2] ? parseInt(hex[2], 16) / 255 : 1 };
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(color);
  if (!rgb || rgb[4] === '0') return null;
  return { key: `${rgb[1]},${rgb[2]},${rgb[3]}`, alpha: rgb[4] ? Number(rgb[4]) : 1 };
}
