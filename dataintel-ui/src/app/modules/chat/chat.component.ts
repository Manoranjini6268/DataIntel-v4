import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { Subscription, filter, startWith } from 'rxjs';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { Menu, MenuModule } from 'primeng/menu';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MenuItem } from 'primeng/api';
import { DashboardService } from '@core/dashboard.service';
import { LucideAngularModule } from 'lucide-angular';
import { AutofocusDirective } from '@core/autofocus.directive';
import { AuthService } from '@core/auth.service';
import { ChatService } from '@core/chat.service';
import { ConversationStore } from '@core/conversation.store';
import { DatasourceService } from '@core/datasource.service';
import { EmphasisPipe } from '@core/emphasis.pipe';
import { starterQuestions } from '@core/starter-questions';
import { formatHeadline, formatValue, isNumericColumn } from '@core/format';
import { ChartPin, ChatChart, ChatMessage, ChatTable, ChatToolCall, Datasource, Manifest } from '@core/models';
import { messageOf } from '../datasources/datasources.component';
import { MarkdownBlock, markdownBlocks } from '@core/markdown-blocks';
import { SetupProgressComponent } from '../welcome/setup-progress.component';
import { AnswerProofComponent } from './answer-proof.component';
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

/** The selector's value for General Chat (PrimeNG's select treats null as "nothing chosen"). */
export const GENERAL_CHAT = 0;

const STARTERS: Record<string, string[]> = {
  GENERAL: ['Explain the difference between a JOIN and a subquery', 'How do I spot seasonality in monthly sales?', 'Write an Elasticsearch query for orders in the last 7 days'],
  MYSQL: ['What tables are in this database?', 'How many rows does each table have?', 'Show the trend over time of the main activity'],
  ELASTICSEARCH: ['What indices and fields are there?', 'How many documents per day this month?', 'Top values of the main category field'],
};

/** The source last asked, so a new chat starts where the user works. */
const SOURCE_KEY = 'di-source-';
const MAX_CONTENTS = 5;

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
  imports: [AutofocusDirective, NgTemplateOutlet, FormsModule, ButtonModule, SelectModule, MenuModule, DialogModule, InputTextModule, LucideAngularModule, EmphasisPipe, ChatChartComponent, AnswerProofComponent, SetupProgressComponent],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss',
})
export class ChatComponent implements OnInit, OnDestroy {
  private readonly chat = inject(ChatService);
  private readonly datasourceApi = inject(DatasourceService);
  private readonly route = inject(ActivatedRoute);
  readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly store = inject(ConversationStore);
  private readonly auth = inject(AuthService);
  readonly canManage = this.auth.canManageData;

  private readonly dashboardApi = inject(DashboardService);

  @ViewChild('scroller') private scroller?: ElementRef<HTMLElement>;
  @ViewChild('pinMenu') private pinMenu?: Menu;

  /** Charts of this conversation that are pinned, keyed `messageId:chartIndex`. */
  readonly pins = signal<Map<string, ChartPin>>(new Map());
  pinItems: MenuItem[] = [];
  newBoardOpen = false;
  newBoardName = '';
  private pinTarget?: { messageId: number; chartIndex: number };

  readonly datasources = signal<Datasource[]>([]);
  readonly datasourcesLoaded = signal(false);
  readonly connected = computed(() => this.datasources().filter((d) => d.status === 'CONNECTED'));
  readonly conversationId = signal<number | null>(null);
  /** The datasource the next question goes to; null is General Chat. */
  readonly selectedDatasourceId = signal<number | null>(null);
  readonly messages = signal<ChatMessage[]>([]);
  readonly loadingMessages = signal(false);
  readonly sending = signal(false);
  draft = '';

  /** Per answer block: whether the table is shown instead of the chart. */
  readonly showTable = signal<Record<string, boolean>>({});

  readonly activeDatasource = computed(() => this.datasources().find((d) => d.id === this.selectedDatasourceId()) ?? null);
  /** Schemas read so far, for the first questions a datasource suggests. */
  private readonly schemas = signal<Record<number, Manifest>>({});
  private readonly schema = computed(() => this.schemas()[this.selectedDatasourceId() ?? 0]);
  readonly starters = computed(() => {
    const own = this.schema() ? starterQuestions(this.schema()) : [];
    return own.length ? own : STARTERS[this.activeDatasource()?.type ?? 'GENERAL'];
  });
  /** What the chosen datasource has in it, biggest first. */
  readonly contents = computed(() => {
    const models = [...(this.schema()?.models ?? [])].sort((a, b) => (b.rowEstimate ?? 0) - (a.rowEstimate ?? 0));
    if (!models.length) return null;
    const shown = models.slice(0, MAX_CONTENTS).map((m) => ({ name: m.name.replace(/_/g, ' '), rows: m.rowEstimate ? `about ${m.rowEstimate.toLocaleString()}` : '' }));
    return { shown, more: models.length - shown.length };
  });
  /** The mode selector: General Chat first, then every connected datasource. */
  readonly modeOptions = computed(() => [
    { id: GENERAL_CHAT, name: 'General Chat', type: null as string | null },
    ...this.connected().map((d) => ({ id: d.id, name: d.name, type: d.type as string | null })),
    // A conversation's datasource that is no longer connected stays visible so the
    // selector never shows a blank; questions to it fail with the engine's reason.
    ...this.datasources()
      .filter((d) => d.status !== 'CONNECTED' && d.id === this.selectedDatasourceId())
      .map((d) => ({ id: d.id, name: `${d.name} (not connected)`, type: d.type as string | null })),
  ]);
  readonly modeValue = computed(() => this.selectedDatasourceId() ?? GENERAL_CHAT);

  private turn?: Subscription;
  private routeSub?: Subscription;
  private newChatSub?: Subscription;

  readonly formatValue = formatValue;
  readonly formatHeadline = formatHeadline;
  readonly isNumericColumn = isNumericColumn;

  constructor() {
    effect(() => {
      const source = this.activeDatasource();
      if (!source || source.status !== 'CONNECTED' || this.messages().length || untracked(this.schemas)[source.id]) return;
      this.datasourceApi.schema(source.id).subscribe({
        next: (schema) => this.schemas.update((all) => ({ ...all, [source.id]: schema })),
        error: () => undefined, // the general suggestions stand in
      });
    });
  }

  ngOnInit(): void {
    this.datasourceApi.list().subscribe({
      next: (list) => {
        this.datasources.set(list);
        this.datasourcesLoaded.set(true);
        if (!this.conversationId()) this.pickSource();
      },
      error: (err) => this.toast.add({ severity: 'error', summary: 'Could not load datasources', detail: messageOf(err) }),
    });
    this.newChatSub = this.store.startNew.subscribe(() => {
      this.stop();
      this.reset();
    });
    // The conversation id lives on the child route; read it on every navigation.
    this.routeSub = this.router.events.pipe(filter((e) => e instanceof NavigationEnd), startWith(null)).subscribe(() => {
      const id = Number(this.route.snapshot.firstChild?.paramMap.get('id'));
      if (id && id !== this.conversationId()) this.open(id);
      if (!id && !this.conversationId() && this.route.snapshot.queryParamMap.has('datasourceId') && this.datasourcesLoaded()) this.pickSource();
      if (!id && this.conversationId()) {
        this.stop();
        this.reset();
      }
    });
  }

  ngOnDestroy(): void {
    this.turn?.unsubscribe();
    this.routeSub?.unsubscribe();
    this.newChatSub?.unsubscribe();
  }

  /** A linked datasource, else the last one used, else the first connected; General Chat when there is none. */
  private pickSource(): void {
    const linked = this.route.snapshot.queryParamMap.get('datasourceId');
    const wanted = linked ?? localStorage.getItem(this.sourceKey());
    if (wanted === String(GENERAL_CHAT)) return this.selectedDatasourceId.set(null);
    const connected = this.connected();
    this.selectedDatasourceId.set((connected.find((d) => String(d.id) === wanted) ?? connected[0])?.id ?? null);
  }

  private sourceKey(): string {
    return SOURCE_KEY + this.auth.user()?.workspace.id;
  }

  private reset(): void {
    this.pickSource();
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
    this.draft = '';
    this.sending.set(true);
    const answer: ChatMessage = { role: 'ASSISTANT', content: { message: '' }, toolCalls: [], streaming: true };
    this.messages.update((list) => [...list, { role: 'USER', content: { message: question, datasourceId }, toolCalls: [] }, answer]);
    this.scrollToEnd();

    const patch = (change: (m: ChatMessage) => ChatMessage) =>
      this.messages.update((list) => list.map((m, i) => (i === list.length - 1 ? change(m) : m)));

    // Every turn says which mode it is in, so switching mid-conversation just works.
    this.turn = this.chat.stream(question, { ...(conversationId ? { conversationId } : {}), datasourceId }).subscribe({
      next: (event) => {
        switch (event.type) {
          case 'conversation':
            if (!conversationId) {
              this.conversationId.set(event.conversationId);
              this.router.navigate(['/chat', event.conversationId], { replaceUrl: true });
              this.store.load();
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
            patch(() => ({ id: event.messageId, role: 'ASSISTANT', content: event.response, toolCalls: event.toolCalls, createdAt: new Date().toISOString() }));
            this.store.load();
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

  setTable(key: string, shown: boolean): void {
    this.showTable.update((state) => ({ ...state, [key]: shown }));
  }

  stepLabel(step: ChatToolCall): string {
    if (step.status === 'RUNNING') return STEP_RUNNING[step.toolName] ?? 'Working…';
    const base = STEP_LABELS[step.toolName] ?? step.toolName;
    if (step.status === 'FAILURE') return `${base}, which failed. Trying again`;
    if (step.toolName === 'datasource_run_query' && step.rowCount != null) return `${base}, ${step.rowCount} row${step.rowCount === 1 ? '' : 's'}`;
    return base;
  }

  setMode(value: number | null): void {
    this.selectedDatasourceId.set(value ? value : null);
    localStorage.setItem(this.sourceKey(), String(value ?? GENERAL_CHAT));
  }

  textBlocks(text: string): MarkdownBlock[] {
    return markdownBlocks(text);
  }

  /**
   * The mode a question was asked in, when it differs from the question before it, for a
   * divider in the thread. Messages from before modes existed carry no datasource.
   */
  modeChange(index: number): string | null {
    const list = this.messages();
    const message = list[index];
    if (message.role !== 'USER' || message.content.datasourceId === undefined) return null;
    const previous = list.slice(0, index).reverse().find((m) => m.role === 'USER');
    const prior = previous?.content.datasourceId;
    if (!previous || prior === undefined || prior === message.content.datasourceId) return null;
    return this.modeName(message.content.datasourceId);
  }

  modeName(datasourceId: number | null | undefined): string {
    return datasourceId ? this.datasourceName(datasourceId) || 'a datasource' : 'General Chat';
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
