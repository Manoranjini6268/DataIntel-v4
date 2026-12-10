import { Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDragPlaceholder, CdkDragPreview, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { LucideAngularModule } from 'lucide-angular';
import { AutofocusDirective } from '@core/autofocus.directive';
import { DashboardService } from '@core/dashboard.service';
import { DashboardDetail, DashboardSummary, PinnedChart } from '@core/models';
import { ChatChartComponent } from '../chat/chat-chart/chat-chart.component';
import { messageOf } from '../datasources/datasources.component';
import {
  GAP_PX,
  MAX_HEIGHT,
  MIN_HEIGHT,
  ROW_HEIGHT_PX,
  ResizeEdge,
  clamp,
  columnsFor,
  spanFor,
  widthFor,
} from './dashboard-grid';

/** A save this long after the last drag or resize, so one gesture is one request. */
const LAYOUT_SAVE_DELAY_MS = 400;

interface ResizeState {
  chartId: number;
  edge: ResizeEdge;
  startX: number;
  startY: number;
  startSpan: number;
  startHeight: number;
  columnPx: number;
}

@Component({
  selector: 'app-dashboards',
  imports: [AutofocusDirective, CdkDropList, CdkDrag, CdkDragHandle, CdkDragPlaceholder, CdkDragPreview, FormsModule, DatePipe, RouterLink, ButtonModule, DialogModule, InputTextModule, LucideAngularModule, ChatChartComponent],
  templateUrl: './dashboards.component.html',
  styleUrl: './dashboards.component.scss',
})
export class DashboardsComponent implements OnInit, OnDestroy {
  private readonly api = inject(DashboardService);
  private readonly route = inject(ActivatedRoute);
  readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);

  readonly boards = signal<DashboardSummary[]>([]);
  readonly board = signal<DashboardDetail | null>(null);
  readonly loading = signal(true);
  readonly refreshingAll = signal(false);
  readonly refreshing = signal<Set<number>>(new Set());
  readonly openSql = signal<Set<number>>(new Set());
  readonly editingTitle = signal<number | null>(null);
  titleText = '';

  nameDialog: 'create' | 'rename' | null = null;
  nameText = '';

  private sub?: Subscription;
  private readonly zone = inject(NgZone);

  /** Columns the grid shows now: 12, 6 or 1, from the grid's own width. */
  readonly columns = signal(12);
  readonly rowHeight = ROW_HEIGHT_PX;
  readonly gap = GAP_PX;
  /** The chart being resized, with its live size for the badge. */
  readonly resizing = signal<{ id: number; span: number; height: number } | null>(null);
  readonly dragging = signal(false);
  readonly saving = signal(false);
  readonly gridTemplate = computed(() => `repeat(${this.columns()}, minmax(0, 1fr))`);

  private gridEl?: HTMLElement;
  private observer?: ResizeObserver;
  private resizeState?: ResizeState;
  private saveTimer?: ReturnType<typeof setTimeout>;

  /** The grid appears once a board with charts loads; watch its width from then on. */
  @ViewChild('grid') set gridRef(ref: ElementRef<HTMLElement> | undefined) {
    if (ref?.nativeElement === this.gridEl) return;
    this.observer?.disconnect();
    this.gridEl = ref?.nativeElement;
    if (!this.gridEl) return;
    this.observer = new ResizeObserver(([entry]) => {
      const columns = columnsFor(entry.contentRect.width);
      if (columns !== this.columns()) this.zone.run(() => this.columns.set(columns));
    });
    this.observer.observe(this.gridEl);
  }

  ngOnInit(): void {
    this.sub = this.route.paramMap.subscribe((params) => {
      this.flushLayout();
      this.load(Number(params.get('id')) || null);
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.observer?.disconnect();
    // Leaving the page mid-debounce still saves the last gesture.
    this.flushLayout();
    this.endResize();
  }

  span(chart: PinnedChart): number {
    const live = this.resizing();
    return live?.id === chart.id ? live.span : spanFor(chart.width, this.columns());
  }

  rows(chart: PinnedChart): number {
    const live = this.resizing();
    return live?.id === chart.id ? live.height : chart.height;
  }

  dropped(event: CdkDragDrop<PinnedChart[]>): void {
    const board = this.board();
    if (!board || event.previousIndex === event.currentIndex) return;
    const charts = [...board.charts];
    moveItemInArray(charts, event.previousIndex, event.currentIndex);
    this.board.set({ ...board, charts });
    this.scheduleSave();
  }

  /**
   * Starts resizing from a handle. Sizes snap to whole columns and rows as the pointer
   * moves, so the grid reflows live and charts never overlap.
   */
  startResize(event: PointerEvent, chart: PinnedChart, edge: ResizeEdge): void {
    if (!this.gridEl || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const columns = this.columns();
    const width = this.gridEl.clientWidth;
    this.resizeState = {
      chartId: chart.id,
      edge,
      startX: event.clientX,
      startY: event.clientY,
      startSpan: spanFor(chart.width, columns),
      startHeight: chart.height,
      columnPx: (width - (columns - 1) * GAP_PX) / columns,
    };
    this.resizing.set({ id: chart.id, span: this.resizeState.startSpan, height: chart.height });
    // Listen on the document so a fast pointer that leaves the handle keeps resizing.
    document.addEventListener('pointermove', this.onResizeMove);
    document.addEventListener('pointerup', this.onResizeEnd);
    document.addEventListener('pointercancel', this.onResizeEnd);
    document.body.classList.add('di-resizing', `di-resizing-${edge}`);
  }

  private readonly onResizeMove = (event: PointerEvent): void => {
    const state = this.resizeState;
    if (!state) return;
    const columns = this.columns();
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    const span = state.edge === 's' || columns === 1
      ? state.startSpan
      : clamp(state.startSpan + Math.round(dx / (state.columnPx + GAP_PX)), Math.min(columns, minSpan(columns)), columns);
    const height = state.edge === 'e'
      ? state.startHeight
      : clamp(state.startHeight + Math.round(dy / (ROW_HEIGHT_PX + GAP_PX)), MIN_HEIGHT, MAX_HEIGHT);
    const live = this.resizing();
    if (live && (live.span !== span || live.height !== height)) {
      this.zone.run(() => this.resizing.set({ id: state.chartId, span, height }));
    }
  };

  private readonly onResizeEnd = (): void => {
    const state = this.resizeState;
    const live = this.resizing();
    this.endResize();
    const board = this.board();
    if (!state || !live || !board) return;
    const chart = board.charts.find((c) => c.id === state.chartId);
    if (!chart) return;
    const columns = this.columns();
    // A width only changes when it was dragged; a height-only drag keeps the stored width
    // exactly, even when the current grid shows it rounded.
    const width = live.span === state.startSpan ? chart.width : widthFor(live.span, columns);
    if (width === chart.width && live.height === chart.height) return;
    this.zone.run(() => {
      this.board.set({ ...board, charts: board.charts.map((c) => (c.id === chart.id ? { ...c, width, height: live.height } : c)) });
      this.scheduleSave();
    });
  };

  private endResize(): void {
    document.removeEventListener('pointermove', this.onResizeMove);
    document.removeEventListener('pointerup', this.onResizeEnd);
    document.removeEventListener('pointercancel', this.onResizeEnd);
    document.body.classList.remove('di-resizing', 'di-resizing-e', 'di-resizing-s', 'di-resizing-se');
    this.resizeState = undefined;
    this.resizing.set(null);
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveLayout(), LAYOUT_SAVE_DELAY_MS);
  }

  private flushLayout(): void {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveLayout();
  }

  private saveLayout(): void {
    this.saveTimer = undefined;
    const board = this.board();
    if (!board) return;
    this.saving.set(true);
    this.api.saveLayout(board.id, board.charts.map((c) => ({ id: c.id, width: c.width, height: c.height }))).subscribe({
      next: () => this.saving.set(false),
      error: (err) => {
        this.saving.set(false);
        this.toast.add({ severity: 'error', summary: 'Could not save the layout', detail: messageOf(err) });
      },
    });
  }

  /** Loads the board list, then the board in the URL — or the first one. */
  private load(id: number | null): void {
    this.loading.set(true);
    this.api.list().subscribe({
      next: (boards) => {
        this.boards.set(boards);
        const target = id ?? boards[0]?.id;
        if (!target) {
          this.board.set(null);
          this.loading.set(false);
          return;
        }
        if (!id) {
          this.router.navigate(['/dashboards', target], { replaceUrl: true });
          return;
        }
        this.api.get(target).subscribe({
          next: (board) => {
            this.board.set(board);
            this.loading.set(false);
          },
          error: (err) => {
            this.loading.set(false);
            this.toast.add({ severity: 'error', summary: 'Dashboard not found', detail: messageOf(err) });
            this.router.navigate(['/dashboards']);
          },
        });
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.add({ severity: 'error', summary: 'Could not load dashboards', detail: messageOf(err) });
      },
    });
  }

  openCreate(): void {
    this.nameText = '';
    this.nameDialog = 'create';
  }

  openRename(): void {
    this.nameText = this.board()?.name ?? '';
    this.nameDialog = 'rename';
  }

  saveName(): void {
    const name = this.nameText.trim();
    if (!name) return;
    const board = this.board();
    const mode = this.nameDialog;
    this.nameDialog = null;
    if (mode === 'create') {
      this.api.create(name).subscribe({ next: (created) => this.router.navigate(['/dashboards', created.id]) });
    } else if (board) {
      this.api.rename(board.id, name).subscribe({ next: () => this.load(board.id) });
    }
  }

  removeBoard(): void {
    const board = this.board();
    if (!board) return;
    this.confirm.confirm({
      header: `Delete ${board.name}?`,
      message: 'Its pinned charts are removed. The chat answers they came from are kept.',
      acceptLabel: 'Delete',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text',
      accept: () => this.api.remove(board.id).subscribe({ next: () => this.router.navigate(['/dashboards']).then(() => this.load(null)) }),
    });
  }

  refreshAll(): void {
    const board = this.board();
    if (!board) return;
    this.refreshingAll.set(true);
    this.api.refreshAll(board.id).subscribe({
      next: (fresh) => {
        this.board.set(fresh);
        this.refreshingAll.set(false);
        const failed = fresh.charts.filter((c) => c.lastError).length;
        this.toast.add(
          failed
            ? { severity: 'warn', summary: `${failed} chart${failed === 1 ? '' : 's'} could not refresh` }
            : { severity: 'success', summary: 'Dashboard refreshed', life: 2000 },
        );
      },
      error: (err) => {
        this.refreshingAll.set(false);
        this.toast.add({ severity: 'error', summary: 'Refresh failed', detail: messageOf(err) });
      },
    });
  }

  refresh(chart: PinnedChart): void {
    const board = this.board();
    if (!board) return;
    this.refreshing.update((s) => new Set(s).add(chart.id));
    this.api.refreshChart(board.id, chart.id).subscribe({
      next: (fresh) => {
        this.replace(fresh);
        this.done(chart.id);
        if (fresh.lastError) this.toast.add({ severity: 'warn', summary: 'Could not refresh', detail: fresh.lastError });
      },
      error: (err) => {
        this.done(chart.id);
        this.toast.add({ severity: 'error', summary: 'Refresh failed', detail: messageOf(err) });
      },
    });
  }

  unpin(chart: PinnedChart): void {
    const board = this.board();
    if (!board) return;
    this.api.unpin(board.id, chart.id).subscribe({
      next: () => this.board.update((b) => (b ? { ...b, charts: b.charts.filter((c) => c.id !== chart.id) } : b)),
    });
  }

  startTitle(chart: PinnedChart): void {
    this.editingTitle.set(chart.id);
    this.titleText = chart.title;
  }

  saveTitle(chart: PinnedChart): void {
    const board = this.board();
    const title = this.titleText.trim();
    this.editingTitle.set(null);
    if (!board || !title || title === chart.title) return;
    this.replace({ ...chart, title });
    this.api.renameChart(board.id, chart.id, title).subscribe();
  }

  toggleSql(id: number): void {
    this.openSql.update((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  private replace(chart: PinnedChart): void {
    this.board.update((b) => (b ? { ...b, charts: b.charts.map((c) => (c.id === chart.id ? { ...c, ...chart } : c)) } : b));
  }

  private done(id: number): void {
    this.refreshing.update((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
  }
}

/** The narrowest span the current grid allows (3 of 12 columns → 2 of 6). */
function minSpan(columns: number): number {
  return Math.max(1, spanFor(3, columns));
}
