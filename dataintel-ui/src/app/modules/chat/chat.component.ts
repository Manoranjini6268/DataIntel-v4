import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { Menu, MenuModule } from 'primeng/menu';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MenuItem } from 'primeng/api';
import { DashboardService } from '@core/dashboard.service';
import { LucideAngularModule } from 'lucide-angular';
import { AutofocusDirective } from '@core/autofocus.directive';
import { ChatService } from '@core/chat.service';
import { DatasourceService } from '@core/datasource.service';
import { EmphasisPipe } from '@core/emphasis.pipe';
import { formatValue, isNumericColumn } from '@core/format';
import { ChartPin, ChatChart, ChatMessage, ChatTable, ChatToolCall, ConversationSummary, Datasource } from '@core/models';
import { messageOf } from '../datasources/datasources.component';
import { ChatChartComponent } from './chat-chart/chat-chart.component';

const STEP_LABELS: Record<string, string> = {
  datasource_describe_tables: 'Looked up table columns',
  datasource_column_values: 'Checked column values',
  datasource_run_query: 'Ran a query',
};
const STEP_RUNNING: Record<string, string> = {
  datasource_describe_tables: 'Looking up table columns…',
  datasource_column_values: 'Checking column values…',
  datasource_run_query: 'Running a query…',
};

const STARTERS: Record<string, string[]> = {
  MYSQL: ['What tables are in this database?', 'How many rows does each table have?', 'Show the trend over time of the main activity'],
  ELASTICSEARCH: ['What indices and fields are there?', 'How many documents per day this month?', 'Top values of the main category field'],
};

/** A chart, or a table, as drawn in an answer: a chart carries its rows' table for the toggle. */
interface AnswerBlock {
  key: string;
  chart?: ChatChart;
  /** The chart's index in its message — what a pin refers to. */
  chartIndex?: number;
  table?: ChatTable;
}

@Component({
  selector: 'app-chat',
  imports: [AutofocusDirective, FormsModule, ButtonModule, SelectModule, MenuModule, DialogModule, InputTextModule, LucideAngularModule, EmphasisPipe, ChatChartComponent],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss',
})
export class ChatComponent implements OnInit, OnDestroy {
  private readonly chat = inject(ChatService);
  private readonly datasourceApi = inject(DatasourceService);
  private readonly route = inject(ActivatedRoute);
  readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);

  private readonly dashboardApi = inject(DashboardService);

  @ViewChild('scroller') private scroller?: ElementRef<HTMLElement>;
  @ViewChild('pinMenu') private pinMenu?: Menu;

  /** Charts of this conversation that are pinned, keyed `messageId:chartIndex`. */
  readonly pins = signal<Map<string, ChartPin>>(new Map());
  pinItems: MenuItem[] = [];
  newBoardOpen = false;
  newBoardName = '';
  private pinTarget?: { messageId: number; chartIndex: number };

  readonly conversations = signal<ConversationSummary[]>([]);
  readonly datasources = signal<Datasource[]>([]);
  readonly connected = computed(() => this.datasources().filter((d) => d.status === 'CONNECTED'));
  readonly conversationId = signal<number | null>(null);
  readonly selectedDatasourceId = signal<number | null>(null);
  readonly messages = signal<ChatMessage[]>([]);
  readonly loadingMessages = signal(false);
  readonly sending = signal(false);
  readonly renamingId = signal<number | null>(null);
  renameText = '';
  draft = '';

  /** Per answer block: whether the table is shown instead of the chart. */
  readonly showTable = signal<Record<string, boolean>>({});
  readonly openSql = signal<Record<string, boolean>>({});

  readonly activeDatasource = computed(() => this.datasources().find((d) => d.id === this.selectedDatasourceId()) ?? null);
  readonly starters = computed(() => STARTERS[this.activeDatasource()?.type ?? 'MYSQL']);

  private turn?: Subscription;
  private routeSub?: Subscription;

  readonly formatValue = formatValue;
  readonly isNumericColumn = isNumericColumn;

  ngOnInit(): void {
    this.datasourceApi.list().subscribe({
      next: (list) => {
        this.datasources.set(list);
        if (!this.selectedDatasourceId()) {
          const wanted = Number(this.route.snapshot.queryParamMap.get('datasourceId'));
          const pick = list.find((d) => d.id === wanted) ?? list.find((d) => d.status === 'CONNECTED');
          if (pick) this.selectedDatasourceId.set(pick.id);
        }
      },
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not load datasources', detail: messageOf(err) }),
    });
    this.loadConversations();
    this.routeSub = this.route.paramMap.subscribe((params) => {
      const id = Number(params.get('id'));
      if (id && id !== this.conversationId()) this.open(id);
      if (!id && this.conversationId() && !this.sending()) this.reset();
    });
  }

  ngOnDestroy(): void {
    this.turn?.unsubscribe();
    this.routeSub?.unsubscribe();
  }

  loadConversations(): void {
    this.chat.conversations().subscribe({ next: (list) => this.conversations.set(list) });
  }

  newChat(): void {
    this.stop();
    this.router.navigate(['/chat']);
    this.reset();
  }

  private reset(): void {
    this.conversationId.set(null);
    this.messages.set([]);
    this.pins.set(new Map());
  }

  private loadPins(conversationId: number): void {
    this.dashboardApi.pins(conversationId).subscribe({
      next: (pins) => this.pins.set(new Map(pins.map((p) => [`${p.messageId}:${p.chartIndex}`, p]))),
    });
  }

  pinOf(message: ChatMessage, block: AnswerBlock): ChartPin | undefined {
    return message.id != null && block.chartIndex != null ? this.pins().get(`${message.id}:${block.chartIndex}`) : undefined;
  }

  /** Opens the dashboard picker for one chart; with no dashboards yet it offers to start one. */
  openPinMenu(event: Event, message: ChatMessage, block: AnswerBlock): void {
    if (message.id == null || block.chartIndex == null) return;
    const target = { messageId: message.id, chartIndex: block.chartIndex };
    this.pinTarget = target;
    // The menu opens after the dashboards load, by when the click event has lost its
    // currentTarget; keep the button so the menu still opens beside it.
    const anchor = event.currentTarget as HTMLElement;
    this.dashboardApi.list().subscribe({
      next: (boards) => {
        // Flat on purpose: once any top-level entry is a group, PrimeNG renders the rest as headers.
        this.pinItems = [
          ...(boards.length
            ? boards.map((b) => ({
                label: `${b.name} (${b.chartCount})`,
                icon: 'pi pi-th-large',
                command: () => this.pinTo(target, b.id),
              }))
            : [{ label: 'My dashboard', icon: 'pi pi-th-large', command: () => this.pinTo(target) }]),
          { separator: true },
          { label: 'New dashboard…', icon: 'pi pi-plus', command: () => this.askNewBoard() },
        ];
        this.pinMenu?.show({ currentTarget: anchor, target: anchor } as unknown as Event);
      },
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not load dashboards', detail: messageOf(err) }),
    });
  }

  private askNewBoard(): void {
    this.newBoardName = '';
    this.newBoardOpen = true;
  }

  createBoardAndPin(): void {
    const name = this.newBoardName.trim();
    const target = this.pinTarget;
    if (!name || !target) return;
    this.newBoardOpen = false;
    this.dashboardApi.create(name).subscribe({
      next: (board) => this.pinTo(target, board.id),
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not create the dashboard', detail: messageOf(err) }),
    });
  }

  private pinTo(target: { messageId: number; chartIndex: number }, dashboardId?: number): void {
    this.dashboardApi.pin(target.messageId, target.chartIndex, dashboardId).subscribe({
      next: () => {
        this.toast.add({ severity: 'success', summary: 'Pinned to dashboard', life: 2500 });
        const id = this.conversationId();
        if (id) this.loadPins(id);
      },
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not pin the chart', detail: messageOf(err) }),
    });
  }

  unpin(pin: ChartPin): void {
    this.dashboardApi.unpin(pin.dashboardId, pin.chartId).subscribe({
      next: () => {
        this.toast.add({ severity: 'info', summary: `Removed from ${pin.dashboardName}`, life: 2500 });
        const id = this.conversationId();
        if (id) this.loadPins(id);
      },
    });
  }

  open(id: number): void {
    this.stop();
    this.conversationId.set(id);
    this.loadingMessages.set(true);
    this.chat.messages(id).subscribe({
      next: ({ conversation, messages }) => {
        this.messages.set(messages);
        this.selectedDatasourceId.set(conversation.datasourceId);
        this.loadingMessages.set(false);
        this.loadPins(id);
        this.scrollToEnd();
      },
      error: (err) => {
        this.loadingMessages.set(false);
        this.toast.add({ severity: 'error', summary: 'Could not open the conversation', detail: messageOf(err) });
        this.router.navigate(['/chat']);
      },
    });
  }

  send(text = this.draft): void {
    const question = text.trim();
    if (!question || this.sending()) return;
    const conversationId = this.conversationId();
    const datasourceId = this.selectedDatasourceId();
    if (!conversationId && !datasourceId) {
      this.toast.add({ severity: 'warn', summary: 'Choose a datasource first' });
      return;
    }
    this.draft = '';
    this.sending.set(true);
    const answer: ChatMessage = { role: 'ASSISTANT', content: { message: '' }, toolCalls: [], streaming: true };
    this.messages.update((list) => [...list, { role: 'USER', content: { message: question }, toolCalls: [] }, answer]);
    this.scrollToEnd();

    const patch = (change: (m: ChatMessage) => ChatMessage) =>
      this.messages.update((list) => list.map((m, i) => (i === list.length - 1 ? change(m) : m)));

    this.turn = this.chat.stream(question, conversationId ? { conversationId } : { datasourceId: datasourceId! }).subscribe({
      next: (event) => {
        switch (event.type) {
          case 'conversation':
            if (!conversationId) {
              this.conversationId.set(event.conversationId);
              this.router.navigate(['/chat', event.conversationId], { replaceUrl: true });
              this.loadConversations();
            }
            break;
          case 'step':
            patch((m) => ({ ...m, toolCalls: upsertStep(m.toolCalls, event) }));
            break;
          case 'delta':
            patch((m) => ({ ...m, content: { ...m.content, message: m.content.message + event.text } }));
            this.scrollToEnd(true);
            break;
          case 'reset':
            patch((m) => ({ ...m, content: { message: '' } }));
            break;
          case 'done':
            patch(() => ({ id: event.messageId, role: 'ASSISTANT', content: event.response, toolCalls: event.toolCalls }));
            this.loadConversations();
            this.scrollToEnd();
            break;
          case 'error':
            patch((m) => ({ ...m, streaming: false, content: { message: event.message, error: true } }));
            break;
        }
      },
      error: (err) => {
        patch((m) => ({ ...m, streaming: false, content: { message: messageOf(err), error: true } }));
        this.sending.set(false);
      },
      complete: () => {
        patch((m) => ({ ...m, streaming: false }));
        this.sending.set(false);
      },
    });
  }

  stop(): void {
    if (!this.turn || this.turn.closed) return;
    this.turn.unsubscribe();
    this.messages.update((list) =>
      list.map((m, i) =>
        i === list.length - 1 && m.streaming
          ? { ...m, streaming: false, content: { ...m.content, message: m.content.message || 'Stopped.' } }
          : m,
      ),
    );
    this.sending.set(false);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.send();
    }
  }

  startRename(c: ConversationSummary, event: Event): void {
    event.stopPropagation();
    this.renamingId.set(c.id);
    this.renameText = c.title;
  }

  saveRename(c: ConversationSummary): void {
    const title = this.renameText.trim();
    this.renamingId.set(null);
    if (!title || title === c.title) return;
    this.chat.rename(c.id, title).subscribe({ next: () => this.loadConversations() });
  }

  remove(c: ConversationSummary, event: Event): void {
    event.stopPropagation();
    this.confirm.confirm({
      header: 'Delete this conversation?',
      message: `"${c.title}" and its answers will be removed.`,
      acceptLabel: 'Delete',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text',
      accept: () =>
        this.chat.remove(c.id).subscribe({
          next: () => {
            if (this.conversationId() === c.id) this.newChat();
            this.loadConversations();
          },
        }),
    });
  }

  blocks(message: ChatMessage, index: number): AnswerBlock[] {
    const { charts = [], tables = [] } = message.content;
    const charted = new Set(charts.map((c) => c.resultId).filter(Boolean));
    return [
      ...charts.map((chart, i) => ({
        key: `${index}-c${i}`,
        chart,
        chartIndex: i,
        table: tables.find((t) => t.resultId && t.resultId === chart.resultId),
      })),
      ...tables.filter((t) => !t.resultId || !charted.has(t.resultId)).map((table, i) => ({ key: `${index}-t${i}`, table })),
    ];
  }

  toggleTable(key: string): void {
    this.showTable.update((state) => ({ ...state, [key]: !state[key] }));
  }

  toggleSql(key: string): void {
    this.openSql.update((state) => ({ ...state, [key]: !state[key] }));
  }

  stepLabel(step: ChatToolCall): string {
    if (step.status === 'RUNNING') return STEP_RUNNING[step.toolName] ?? 'Working…';
    const base = STEP_LABELS[step.toolName] ?? step.toolName;
    if (step.status === 'FAILURE') return `${base} — failed, retrying`;
    if (step.toolName === 'datasource_run_query' && step.rowCount != null) return `${base} — ${step.rowCount} row${step.rowCount === 1 ? '' : 's'}`;
    return base;
  }

  paragraphs(text: string): string[] {
    return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  }

  isBullet(line: string): boolean {
    return /^\s*([-*•]|\d+[.)])\s+/.test(line);
  }

  stripBullet(line: string): string {
    return line.replace(/^\s*([-*•]|\d+[.)])\s+/, '');
  }

  copy(text: string): void {
    navigator.clipboard?.writeText(text).then(() => this.toast.add({ severity: 'info', summary: 'Copied', life: 1500 }));
  }

  datasourceName(id: number): string {
    return this.datasources().find((d) => d.id === id)?.name ?? '';
  }

  private scrollToEnd(onlyIfNear = false): void {
    setTimeout(() => {
      const el = this.scroller?.nativeElement;
      if (!el) return;
      if (onlyIfNear && el.scrollHeight - el.scrollTop - el.clientHeight > 160) return;
      el.scrollTop = el.scrollHeight;
    });
  }
}

function upsertStep(steps: ChatToolCall[], event: { id: string; toolName: string; status: ChatToolCall['status'] }): ChatToolCall[] {
  const found = steps.find((s) => s.id === event.id);
  if (found) return steps.map((s) => (s.id === event.id ? { ...s, status: event.status } : s));
  return [...steps, { id: event.id, toolName: event.toolName, status: event.status }];
}
