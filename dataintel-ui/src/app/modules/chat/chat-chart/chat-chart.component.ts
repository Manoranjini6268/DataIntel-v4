import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, effect, input } from '@angular/core';
import { Chart, ChartConfiguration, registerables } from 'chart.js';

Chart.register(...registerables);

const CHART_HEIGHT_PX = 300;
/** One horizontal bar with its label stays readable at this height. */
const BAR_ROW_PX = 28;
const AXIS_ROOM_PX = 70;
const MAX_CHART_HEIGHT_PX = 900;
const MAX_TICK_LABEL = 22;

/**
 * Draws a Chart.js config the API compiled with flint-chart from a query's rows. The
 * config is complete; this only sizes it and keeps long category labels readable.
 *
 * In chat the chart picks its own height. With `fill` (a dashboard cell) it takes the
 * size of its container instead, and Chart.js redraws as the cell is resized.
 */
@Component({
  selector: 'app-chat-chart',
  template: `<div class="frame" [class.fill]="fill()" [style.height.px]="fill() ? null : height"><canvas #canvas></canvas></div>`,
  styles: `
    :host { display: block; min-height: 0; }
    :host(.fill) { height: 100%; }
    .frame { position: relative; width: 100%; }
    .frame.fill { height: 100%; }
  `,
  host: { '[class.fill]': 'fill()' },
})
export class ChatChartComponent implements AfterViewInit, OnDestroy {
  readonly config = input.required<Record<string, unknown>>();
  /** Fill the container (a dashboard cell) rather than choosing a height. */
  readonly fill = input(false);
  @ViewChild('canvas') private canvas?: ElementRef<HTMLCanvasElement>;
  private chart?: Chart;
  height = CHART_HEIGHT_PX;

  constructor() {
    effect(() => {
      const config = this.config();
      if (this.canvas) this.render(config);
    });
  }

  ngAfterViewInit(): void {
    this.render(this.config());
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }

  private render(source: Record<string, unknown>): void {
    if (!this.canvas) return;
    const config = structuredClone(source) as unknown as ChartConfiguration;
    const options = (config.options ??= {}) as Record<string, any>;
    options['responsive'] = true;
    options['maintainAspectRatio'] = false;
    options['animation'] = { duration: 250 };

    const labels = (config.data?.labels ?? []) as unknown[];
    const horizontal = options['indexAxis'] === 'y';
    this.height = horizontal
      ? Math.min(MAX_CHART_HEIGHT_PX, Math.max(CHART_HEIGHT_PX, labels.length * BAR_ROW_PX + AXIS_ROOM_PX))
      : CHART_HEIGHT_PX;

    const categoryAxis = horizontal ? 'y' : 'x';
    const scale = options['scales']?.[categoryAxis];
    if (scale && ['bar', 'line'].includes(String(config.type))) {
      scale.ticks = {
        ...(scale.ticks ?? {}),
        // In a fixed-size cell every label cannot always fit; Chart.js skips some instead of overlapping.
        autoSkip: !horizontal || this.fill(),
        callback(this: any, value: number | string) {
          const label = String(this.getLabelForValue(Number(value)) ?? value);
          return label.length > MAX_TICK_LABEL ? `${label.slice(0, MAX_TICK_LABEL - 1)}…` : label;
        },
      };
    }
    const legend = (options['plugins'] ??= {}).legend ?? {};
    options['plugins'].legend = { ...legend, labels: { ...(legend.labels ?? {}), boxWidth: 12, font: { size: 11 } } };

    this.chart?.destroy();
    // The frame's height binding has to land before Chart.js measures it.
    queueMicrotask(() => {
      if (this.canvas) this.chart = new Chart(this.canvas.nativeElement, config);
    });
  }
}
