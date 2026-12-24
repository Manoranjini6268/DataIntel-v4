import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, computed, effect, inject, input } from '@angular/core';
import { Chart, ChartConfiguration, registerables } from 'chart.js';
import { ThemeService } from '@core/theme.service';
import { applyTheme, chartColors, crosshair, directLabels, unfinishedMonth } from './chart-theme';

Chart.register(...registerables, crosshair, directLabels);

const CHART_HEIGHT_PX = 280;
/** One horizontal bar with its label stays readable at this height. */
const BAR_ROW_PX = 34;
const AXIS_ROOM_PX = 40;
const MAX_CHART_HEIGHT_PX = 900;

/**
 * Draws a Chart.js config the API compiled with flint-chart from a query's rows. The
 * config is complete; this sizes it and dresses it in the current theme.
 *
 * In chat the chart picks its own height. With `fill` (a dashboard cell) it takes the
 * size of its container instead, and Chart.js redraws as the cell is resized.
 */
@Component({
  selector: 'app-chat-chart',
  template: `<div class="frame" [class.fill]="fill()" [style.height.px]="fill() ? null : height()"><canvas #canvas role="img" [attr.aria-label]="label() || 'Chart'"></canvas></div>
    @if (unfinished(); as month) { <p>{{ month }} was not over yet, so its figure is partial.</p> }`,
  styles: `
    :host { display: block; min-height: 0; }
    :host(.fill) { display: flex; flex-direction: column; height: 100%; }
    p { flex: none; margin: 6px 0 0; font-size: 13px; color: var(--di-muted); }
    .frame { position: relative; width: 100%; }
    .frame.fill { flex: 1; min-height: 0; }
  `,
  host: { '[class.fill]': 'fill()' },
})
export class ChatChartComponent implements AfterViewInit, OnDestroy {
  private readonly theme = inject(ThemeService);

  readonly config = input.required<Record<string, unknown>>();
  /** What the chart shows, for screen readers. */
  readonly label = input<string>();
  /** When the rows were read, to tell a finished month from a running one. */
  readonly asOf = input<string | null>();
  readonly unfinished = computed(() => unfinishedMonth(this.config(), this.asOf()));
  /** Fill the container (a dashboard cell) rather than choosing a height. */
  readonly fill = input(false);
  @ViewChild('canvas') private canvas?: ElementRef<HTMLCanvasElement>;
  private chart?: Chart;

  readonly height = computed(() => {
    const config = this.config() as { data?: { labels?: unknown[] }; options?: { indexAxis?: string } };
    if (config.options?.indexAxis !== 'y') return CHART_HEIGHT_PX;
    return Math.min(MAX_CHART_HEIGHT_PX, Math.max(120, (config.data?.labels?.length ?? 0) * BAR_ROW_PX + AXIS_ROOM_PX));
  });

  constructor() {
    effect(() => {
      this.theme.dark(); // drawn again in the other theme's colours
      const config = this.config();
      if (this.canvas) this.render(config);
    });
  }

  ngAfterViewInit(): void {
    this.render(this.config());
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
    this.canvas = undefined;
  }

  private render(source: Record<string, unknown>): void {
    // The frame's height and the page's theme both have to land before the chart measures them.
    queueMicrotask(() => {
      if (!this.canvas) return;
      const config = structuredClone(source) as unknown as ChartConfiguration;
      applyTheme(config, chartColors(this.canvas.nativeElement), this.fill(), !!this.unfinished());
      this.chart?.destroy();
      this.chart = new Chart(this.canvas.nativeElement, config);
    });
  }
}
