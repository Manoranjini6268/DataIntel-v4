import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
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

@Component({
  selector: 'app-dashboards',
  imports: [AutofocusDirective, FormsModule, DatePipe, RouterLink, ButtonModule, DialogModule, InputTextModule, LucideAngularModule, ChatChartComponent],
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

  ngOnInit(): void {
    this.sub = this.route.paramMap.subscribe((params) => this.load(Number(params.get('id')) || null));
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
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

  move(chart: PinnedChart, step: -1 | 1): void {
    const board = this.board();
    if (!board) return;
    const ids = board.charts.map((c) => c.id);
    const at = ids.indexOf(chart.id);
    const to = at + step;
    if (to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    this.board.set({ ...board, charts: ids.map((id) => board.charts.find((c) => c.id === id)!) });
    this.api.reorder(board.id, ids).subscribe();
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
