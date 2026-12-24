import { Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { LucideAngularModule } from 'lucide-angular';
import { AgoPipe } from '@core/ago.pipe';
import { AutofocusDirective } from '@core/autofocus.directive';
import { DashboardService } from '@core/dashboard.service';
import { DashboardDetail, DashboardSummary, PinnedChart } from '@core/models';
import { ChatChartComponent } from '../chat/chat-chart/chat-chart.component';
import { messageOf } from '../datasources/datasources.component';
import {
  Cell,
  GAP_PX,
  GRID_COLUMNS,
  MAX_HEIGHT,
  MIN_HEIGHT,
  MIN_WIDTH,
  ROW_HEIGHT_PX,
  ResizeEdge,
  clamp,
  columnsFor,
  fitTo,
  place,
  settle,
} from './dashboard-grid';

/** A save this long after the last drag or resize, so one gesture is one request. */
const LAYOUT_SAVE_DELAY_MS = 400;
/** The pointer has to travel this far before a press on a header becomes a drag. */
const DRAG_THRESHOLD_PX = 4;
/** Near the top or bottom of the scrolling area a drag scrolls the page. */
const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_STEP_PX = 14;

/** A drag or resize in progress. */
interface Gesture {
  kind: 'move' | 'resize';
  id: number;
  edge?: ResizeEdge;
  start: Cell;
  startX: number;
  startY: number;
  /** Where in the card the pointer took hold, so the card stays under it. */
  grabX: number;
  grabY: number;
  pointerX: number;
  pointerY: number;
  active: boolean;
}

@Component({
  selector: 'app-dashboards',
  imports: [AutofocusDirective, FormsModule, DatePipe, AgoPipe, RouterLink, ButtonModule, DialogModule, InputTextModule, LucideAngularModule, ChatChartComponent],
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

  /** Columns the grid shows now: 12, or 1 on a phone, from the grid's own width. */
  readonly columns = signal(GRID_COLUMNS);
  readonly rowHeight = ROW_HEIGHT_PX;
  readonly gap = GAP_PX;
  readonly saving = signal(false);
  readonly gridTemplate = computed(() => `repeat(${this.columns()}, minmax(0, 1fr))`);
  /** Charts are arranged on the full 12-column grid; narrower grids only show the result. */
  readonly editable = computed(() => this.columns() === GRID_COLUMNS);

  /** The layout while a chart is being dragged or resized, before it is kept. */
  private readonly preview = signal<Cell[] | null>(null);
  readonly gesture = signal<Gesture | null>(null);

  /** Every chart's place as stored; only an overlap (from older data) is pushed apart. */
  private readonly stored = computed(() =>
    settle((this.board()?.charts ?? []).map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.width, h: c.height }))),
  );
  /** Where each chart is drawn now, by id. */
  readonly cells = computed(() => new Map(fitTo(this.preview() ?? this.stored(), this.columns()).map((c) => [c.id, c])));
  /** Rows the grid needs, plus room below while dragging so a chart can be dropped there. */
  readonly gridRows = computed(() => {
    let bottom = 0;
    for (const c of this.cells().values()) bottom = Math.max(bottom, c.y + c.h);
    const g = this.gesture();
    return g?.active ? bottom + g.start.h : bottom;
  });

  private gridEl?: HTMLElement;
  private observer?: ResizeObserver;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private scrollFrame?: number;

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
    this.stopListening();
    // Leaving the page mid-debounce still saves the last gesture.
    this.flushLayout();
  }

  /** The chart being dragged or resized. */
  gestureChart(): PinnedChart | undefined {
    const id = this.gesture()?.id;
    return this.board()?.charts.find((c) => c.id === id);
  }

  cell(chart: PinnedChart): Cell {
    return this.cells().get(chart.id) ?? { id: chart.id, x: 0, y: 0, w: this.columns(), h: chart.height };
  }

  area(cell: Cell): string {
    return `${cell.y + 1} / ${cell.x + 1} / span ${cell.h} / span ${cell.w}`;
  }

  /** The dragged card follows the pointer; its cell below shows where it will land. */
  dragTransform(chart: PinnedChart): string | null {
    const g = this.gesture();
    if (!g?.active || g.kind !== 'move' || g.id !== chart.id || !this.gridEl) return null;
    const { left, top } = this.cellOrigin(this.cell(chart));
    return `translate(${g.pointerX - g.grabX - left}px, ${g.pointerY - g.grabY - top}px)`;
  }

  /** Starts a drag from a card's header: the card can go to any cell, empty or not. */
  startMove(event: PointerEvent, chart: PinnedChart): void {
    if (!this.editable() || event.button !== 0 || this.editingTitle() === chart.id) return;
    const card = (event.currentTarget as HTMLElement).closest('.card') as HTMLElement;
    const rect = card.getBoundingClientRect();
    this.begin(event, { kind: 'move', id: chart.id, grabX: event.clientX - rect.left, grabY: event.clientY - rect.top });
  }

  /** Starts resizing from an edge or corner; sizes snap to whole columns and rows. */
  startResize(event: PointerEvent, chart: PinnedChart, edge: ResizeEdge): void {
    if (!this.editable() || event.button !== 0) return;
    event.stopPropagation();
    this.begin(event, { kind: 'resize', id: chart.id, edge, grabX: 0, grabY: 0 });
    document.body.classList.add('di-resizing', `di-resizing-${edge}`);
  }

  private begin(event: PointerEvent, g: Pick<Gesture, 'kind' | 'id' | 'edge' | 'grabX' | 'grabY'>): void {
    const start = this.stored().find((c) => c.id === g.id);
    if (!start || !this.gridEl) return;
    event.preventDefault();
    this.gesture.set({
      ...g,
      start,
      startX: event.clientX,
      startY: event.clientY,
      pointerX: event.clientX,
      pointerY: event.clientY,
      active: g.kind === 'resize',
    });
    if (g.kind === 'resize') this.preview.set(this.stored());
    // Listen on the document so a fast pointer that leaves the card keeps the gesture going.
    document.addEventListener('pointermove', this.onMove);
    document.addEventListener('pointerup', this.onEnd);
    document.addEventListener('pointercancel', this.onCancel);
    document.addEventListener('keydown', this.onKey);
  }

  private readonly onMove = (event: PointerEvent): void => {
    const g = this.gesture();
    if (!g) return;
    const moved = Math.hypot(event.clientX - g.startX, event.clientY - g.startY) >= DRAG_THRESHOLD_PX;
    const active = g.active || moved;
    if (!active) return;
    if (!g.active) document.body.classList.add('di-dragging');
    this.zone.run(() => {
      this.gesture.set({ ...g, active, pointerX: event.clientX, pointerY: event.clientY });
      this.track();
    });
    this.autoScroll(event.clientY);
  };

  /** Works out the cell under the pointer and lays the other charts out around it. */
  private track(): void {
    const g = this.gesture();
    if (!g?.active || !this.gridEl) return;
    const step = this.columnPx() + GAP_PX;
    const rowStep = ROW_HEIGHT_PX + GAP_PX;
    const grid = this.gridEl.getBoundingClientRect();
    let target: Cell;
    if (g.kind === 'move') {
      const x = clamp(Math.round((g.pointerX - g.grabX - grid.left) / step), 0, GRID_COLUMNS - g.start.w);
      const y = Math.max(0, Math.round((g.pointerY - g.grabY - grid.top) / rowStep));
      target = { ...g.start, x, y };
    } else {
      const w = g.edge === 's' ? g.start.w : clamp(g.start.w + Math.round((g.pointerX - g.startX) / step), MIN_WIDTH, GRID_COLUMNS - g.start.x);
      const h = g.edge === 'e' ? g.start.h : clamp(g.start.h + Math.round((g.pointerY - g.startY) / rowStep), MIN_HEIGHT, MAX_HEIGHT);
      target = { ...g.start, w, h };
    }
    const next = place(this.stored(), target);
    if (!sameLayout(next, this.preview())) this.preview.set(next);
  }

  private readonly onEnd = (): void => {
    const g = this.gesture();
    const layout = this.preview();
    this.zone.run(() => {
      this.finish();
      if (!g?.active || !layout || sameLayout(layout, this.stored())) return;
      const byId = new Map(layout.map((c) => [c.id, c]));
      this.board.update((b) =>
        b
          ? {
              ...b,
              charts: b.charts.map((c) => {
                const cell = byId.get(c.id);
                return cell ? { ...c, x: cell.x, y: cell.y, width: cell.w, height: cell.h } : c;
              }),
            }
          : b,
      );
      this.scheduleSave();
    });
  };

  /** Escape, or a cancelled pointer, puts everything back where it was. */
  private readonly onCancel = (): void => this.zone.run(() => this.finish());
  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') this.onCancel();
  };

  private finish(): void {
    this.stopListening();
    this.gesture.set(null);
    this.preview.set(null);
  }

  private stopListening(): void {
    document.removeEventListener('pointermove', this.onMove);
    document.removeEventListener('pointerup', this.onEnd);
    document.removeEventListener('pointercancel', this.onCancel);
    document.removeEventListener('keydown', this.onKey);
    document.body.classList.remove('di-dragging', 'di-resizing', 'di-resizing-e', 'di-resizing-s', 'di-resizing-se');
    if (this.scrollFrame) cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = undefined;
  }

  private columnPx(): number {
    const columns = this.columns();
    return ((this.gridEl?.clientWidth ?? 0) - (columns - 1) * GAP_PX) / columns;
  }

  /** The viewport position of a cell's top-left corner. */
  private cellOrigin(cell: Cell): { left: number; top: number } {
    const grid = this.gridEl!.getBoundingClientRect();
    return { left: grid.left + cell.x * (this.columnPx() + GAP_PX), top: grid.top + cell.y * (ROW_HEIGHT_PX + GAP_PX) };
  }

  /** Scrolls while the pointer is held near the top or bottom edge of the scrolling area. */
  private autoScroll(pointerY: number): void {
    if (this.scrollFrame) cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = undefined;
    const scroller = scrollParent(this.gridEl);
    const box = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
    const delta = pointerY < box.top + AUTO_SCROLL_EDGE_PX ? -AUTO_SCROLL_STEP_PX : pointerY > box.bottom - AUTO_SCROLL_EDGE_PX ? AUTO_SCROLL_STEP_PX : 0;
    if (!delta) return;
    const tick = () => {
      const before = scroller.scrollTop;
      scroller.scrollTop += delta;
      if (scroller.scrollTop === before || !this.gesture()?.active) return;
      this.zone.run(() => this.track());
      this.scrollFrame = requestAnimationFrame(tick);
    };
    this.scrollFrame = requestAnimationFrame(tick);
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
    const layout = board.charts.map((c) => ({ id: c.id, x: c.x, y: c.y, width: c.width, height: c.height }));
    this.api.saveLayout(board.id, layout).subscribe({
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

function sameLayout(a: Cell[] | null, b: Cell[] | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const byId = new Map(b.map((c) => [c.id, c]));
  return a.every((c) => {
    const o = byId.get(c.id);
    return !!o && o.x === c.x && o.y === c.y && o.w === c.w && o.h === c.h;
  });
}

/** The nearest ancestor that scrolls vertically, or the page. */
function scrollParent(el: HTMLElement | undefined): HTMLElement {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement as HTMLElement;
}
