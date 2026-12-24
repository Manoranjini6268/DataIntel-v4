import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Dashboard } from '../../models/entities/dashboard.entity';
import { DashboardChart } from '../../models/entities/dashboard-chart.entity';
import { ChatMessage, ChatMessageRole } from '../../models/entities/chat-message.entity';
import { ChatConversation } from '../../models/entities/chat-conversation.entity';
import { ChartCompilerService, humanize } from '../chat/agent/chart-compiler.service';
import type { ChatOwner } from '../chat/chat.service';
import type { ChartSpec } from '../chat/agent/chat-agent-context';
import type { ResultColumn } from '../engine/engine.types';
import { GRID_COLUMNS } from './dtos/dashboard.dto';
import { EngineClient } from '../engine/engine.client';
import { EngineError } from '../engine/engine.types';

/** Charts refreshed at once when a whole dashboard refreshes, so one board cannot swamp a datasource. */
const REFRESH_CONCURRENCY = 4;
const DEFAULT_DASHBOARD_NAME = 'My dashboard';

export interface ChartView {
  id: number;
  title: string;
  chartType: string;
  config: Record<string, unknown>;
  query: string;
  datasourceId: number;
  datasourceName?: string;
  datasourceType?: string;
  position: number;
  x: number;
  y: number;
  width: number;
  height: number;
  lastRefreshedAt: Date | null;
  lastError: string | null;
}

/**
 * Dashboards of charts pinned from chat answers. Only charts are pinned — a table or a
 * headline figure stays in its answer. A pinned chart keeps its query and spec, so a
 * refresh draws it again from the rows the datasource holds now.
 */
@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    @InjectRepository(Dashboard) private readonly dashboards: Repository<Dashboard>,
    @InjectRepository(DashboardChart) private readonly charts: Repository<DashboardChart>,
    @InjectRepository(ChatMessage) private readonly messages: Repository<ChatMessage>,
    @InjectRepository(ChatConversation) private readonly conversations: Repository<ChatConversation>,
    private readonly engine: EngineClient,
    private readonly compiler: ChartCompilerService,
  ) {}

  async list(tenantId: number) {
    const rows = await this.dashboards
      .createQueryBuilder('d')
      .loadRelationCountAndMap('d.chartCount', 'd.charts')
      .where('d.tenant_id = :tenantId', { tenantId })
      .orderBy('d.created_at', 'ASC')
      .getMany();
    return rows.map((d) => ({ id: d.id, name: d.name, chartCount: (d as Dashboard & { chartCount: number }).chartCount, updatedAt: d.updatedAt }));
  }

  create(tenantId: number, name: string): Promise<Dashboard> {
    return this.dashboards.save(this.dashboards.create({ tenantId, name }));
  }

  async rename(tenantId: number, id: number, name: string) {
    await this.find(tenantId, id);
    await this.dashboards.update({ id, tenantId }, { name });
    return { id, name };
  }

  async remove(tenantId: number, id: number) {
    await this.find(tenantId, id);
    await this.dashboards.delete({ id, tenantId });
    return { deleted: true };
  }

  async get(tenantId: number, id: number) {
    const dashboard = await this.find(tenantId, id);
    const charts = await this.charts.find({
      where: { dashboardId: id },
      relations: { datasource: true },
      order: { y: 'ASC', x: 'ASC', id: 'ASC' },
    });
    return { id: dashboard.id, name: dashboard.name, charts: charts.map(view) };
  }

  /**
   * Pins one chart of a stored answer. The dashboard is created first when the caller
   * names none and the tenant has none yet ("My dashboard").
   */
  async pin({ tenantId, userId }: ChatOwner, dashboardId: number | 'default', messageId: number, chartIndex: number, title?: string): Promise<ChartView> {
    const dashboard = dashboardId === 'default' ? await this.defaultDashboard(tenantId) : await this.find(tenantId, dashboardId);
    const message = await this.messages.findOne({ where: { id: messageId } });
    const conversation = message && (await this.conversations.findOne({ where: { id: message.conversationId, tenantId, userId } }));
    if (!message || !conversation || message.role !== ChatMessageRole.ASSISTANT) {
      throw new NotFoundException({ code: 'ERR_NF_MESSAGE', message: 'That answer was not found.' });
    }
    const chart = message.content.charts?.[chartIndex];
    if (!chart) throw new NotFoundException({ code: 'ERR_NF_CHART', message: 'That answer has no such chart.' });
    const query = message.content.queries?.find((q) => q.resultId === chart.resultId)?.query;
    if (!query) {
      throw new BadRequestException({ code: 'ERR_CHART_NO_QUERY', message: 'This chart has no query behind it, so it cannot be kept up to date.' });
    }

    // The datasource the answer came from; older answers did not record it, and their
    // conversation could not change datasource, so its own is the one.
    const datasourceId = message.content.datasourceId ?? conversation.datasourceId;
    if (!datasourceId) {
      throw new BadRequestException({ code: 'ERR_CHART_NO_DATASOURCE', message: 'This answer has no datasource behind it, so it cannot be pinned.' });
    }

    const existing = await this.charts.findOne({
      where: { dashboardId: dashboard.id, sourceMessageId: messageId, sourceChartIndex: chartIndex },
      relations: { datasource: true },
    });
    if (existing) return view(existing);

    const last = await this.charts.findOne({ where: { dashboardId: dashboard.id }, order: { position: 'DESC' } });
    // A new chart goes on a fresh row below everything else on the board.
    const bottom = await this.charts
      .createQueryBuilder('c')
      .select('COALESCE(MAX(c.grid_y + c.height), 0)', 'bottom')
      .where('c.dashboard_id = :id', { id: dashboard.id })
      .getRawOne<{ bottom: string | number }>();
    const saved = await this.charts.save(
      this.charts.create({
        dashboardId: dashboard.id,
        datasourceId,
        title: title || chart.title || this.questionBefore(message) || 'Chart',
        chartType: chart.chartType,
        query,
        spec: chart.spec ?? null,
        config: chart.config,
        position: (last?.position ?? -1) + 1,
        x: 0,
        y: Number(bottom?.bottom ?? 0),
        sourceMessageId: messageId,
        sourceChartIndex: chartIndex,
        lastRefreshedAt: message.createdAt,
      }),
    );
    await this.dashboards.update({ id: dashboard.id }, { updatedAt: new Date() });
    return view(await this.findChart(tenantId, dashboard.id, saved.id));
  }

  /** Which charts of a conversation's answers are pinned, and where. */
  async pinsForConversation({ tenantId, userId }: ChatOwner, conversationId: number) {
    const conversation = await this.conversations.findOne({ where: { id: conversationId, tenantId, userId } });
    if (!conversation) return [];
    const messageIds = (await this.messages.find({ where: { conversationId }, select: { id: true } })).map((m) => m.id);
    if (!messageIds.length) return [];
    const pinned = await this.charts.find({ where: { sourceMessageId: In(messageIds) }, relations: { dashboard: true } });
    return pinned
      .filter((p) => p.dashboard?.tenantId === tenantId)
      .map((p) => ({ chartId: p.id, dashboardId: p.dashboardId, dashboardName: p.dashboard!.name, messageId: p.sourceMessageId, chartIndex: p.sourceChartIndex }));
  }

  async renameChart(tenantId: number, dashboardId: number, chartId: number, title: string) {
    const chart = await this.findChart(tenantId, dashboardId, chartId);
    await this.charts.update({ id: chart.id }, { title });
    return { id: chart.id, title };
  }

  async unpin(tenantId: number, dashboardId: number, chartId: number) {
    const chart = await this.findChart(tenantId, dashboardId, chartId);
    await this.charts.delete({ id: chart.id });
    return { deleted: true };
  }

  async reorder(tenantId: number, dashboardId: number, chartIds: number[]) {
    await this.find(tenantId, dashboardId);
    const owned = new Set((await this.charts.find({ where: { dashboardId }, select: { id: true } })).map((c) => c.id));
    const order = chartIds.filter((id) => owned.has(id));
    await Promise.all(order.map((id, position) => this.charts.update({ id, dashboardId }, { position })));
    return this.get(tenantId, dashboardId);
  }

  /**
   * Saves the board's layout in one go: each chart's place and size. Ids that are not
   * this board's are ignored, so a stale client cannot move another board's charts.
   * Position follows reading order (top to bottom, then left to right), which is how
   * the charts stack on a phone.
   */
  async saveLayout(tenantId: number, dashboardId: number, items: { id: number; x: number; y: number; width: number; height: number }[]) {
    await this.find(tenantId, dashboardId);
    const owned = new Set((await this.charts.find({ where: { dashboardId }, select: { id: true } })).map((c) => c.id));
    const layout = items
      .filter((item) => owned.has(item.id))
      .map((item) => ({ ...item, width: Math.min(item.width, GRID_COLUMNS - item.x) }))
      .sort((a, b) => a.y - b.y || a.x - b.x);
    await this.charts.manager.transaction(async (manager) => {
      for (const [position, item] of layout.entries()) {
        await manager.update(DashboardChart, { id: item.id, dashboardId }, { position, x: item.x, y: item.y, width: item.width, height: item.height });
      }
    });
    return this.get(tenantId, dashboardId);
  }

  async refreshChart(tenantId: number, dashboardId: number, chartId: number): Promise<ChartView> {
    const chart = await this.findChart(tenantId, dashboardId, chartId);
    return this.redraw(tenantId, chart);
  }

  async refreshAll(tenantId: number, dashboardId: number) {
    await this.find(tenantId, dashboardId);
    const charts = await this.charts.find({ where: { dashboardId }, relations: { datasource: true } });
    const queue = [...charts];
    await Promise.all(
      Array.from({ length: Math.min(REFRESH_CONCURRENCY, queue.length) }, async () => {
        for (let chart = queue.shift(); chart; chart = queue.shift()) await this.redraw(tenantId, chart);
      }),
    );
    return this.get(tenantId, dashboardId);
  }

  /**
   * Re-runs the chart's query and draws it again from the new rows. A failure keeps the
   * last good drawing and records why, so the board still shows something true-as-of.
   */
  private async redraw(tenantId: number, chart: DashboardChart): Promise<ChartView> {
    let patch: Pick<Partial<DashboardChart>, 'config' | 'chartType' | 'lastRefreshedAt' | 'lastError' | 'spec'>;
    try {
      const result = await this.engine.runQuery({ tenantId, sourceId: chart.datasourceId }, chart.query);
      const stored = { id: `pin${chart.id}`, query: result.sql, result };
      // A chart pinned from an answer saved before specs were recorded gets its spec back
      // from its own drawing; guessing fields from the rows' shape can chart the wrong measure.
      const spec = chart.spec ?? inferSpec(chart, result.columns);
      const drawn = spec ? this.compiler.compileChart({ resultId: stored.id, title: chart.title, ...spec }, stored) : undefined;
      patch = drawn
        ? { config: drawn.config, chartType: drawn.chartType, lastRefreshedAt: new Date(), lastError: null, ...(chart.spec ? {} : { spec: drawn.spec ?? spec }) }
        : {
            lastError: !spec
              ? 'This chart was pinned from an older answer and cannot be redrawn. Ask the question again and pin the new chart.'
              : result.rowCount < 2
                ? 'The query now returns too few rows to chart.'
                : 'The chart could not be drawn from the new rows.',
          };
    } catch (err) {
      const message = err instanceof EngineError ? err.body.message : String(err);
      this.logger.warn(`Refreshing pinned chart ${chart.id} failed: ${message}`);
      patch = { lastError: message.slice(0, 1000) };
    }
    // TypeORM's deep-partial type cannot follow a JSON column's Record type.
    await this.charts.update({ id: chart.id }, patch as never);
    return view({ ...chart, ...patch });
  }

  private async defaultDashboard(tenantId: number): Promise<Dashboard> {
    const first = await this.dashboards.findOne({ where: { tenantId }, order: { createdAt: 'ASC', id: 'ASC' } });
    return first ?? this.create(tenantId, DEFAULT_DASHBOARD_NAME);
  }

  private questionBefore(message: ChatMessage): string | undefined {
    // Titles fall back to nothing rather than a second lookup; the agent nearly always titles charts.
    return message.content.message?.split(/[.\n]/)[0]?.replace(/\*\*/g, '').slice(0, 120) || undefined;
  }

  private async find(tenantId: number, id: number): Promise<Dashboard> {
    const dashboard = await this.dashboards.findOne({ where: { id, tenantId } });
    if (!dashboard) throw new NotFoundException({ code: 'ERR_NF_DASHBOARD', message: 'Dashboard not found' });
    return dashboard;
  }

  private async findChart(tenantId: number, dashboardId: number, chartId: number): Promise<DashboardChart> {
    await this.find(tenantId, dashboardId);
    const chart = await this.charts.findOne({ where: { id: chartId, dashboardId }, relations: { datasource: true } });
    if (!chart) throw new NotFoundException({ code: 'ERR_NF_DASHBOARD_CHART', message: 'Pinned chart not found' });
    return chart;
  }
}

/**
 * The fields a chart was drawn from, read back from its Chart.js config: the axis
 * titles and series names are the result's column names, humanized. Undefined when
 * they cannot be matched to the result's columns.
 */
export function inferSpec(chart: Pick<DashboardChart, 'chartType' | 'config'>, columns: ResultColumn[]): ChartSpec | undefined {
  const byLabel = new Map(columns.map((c) => [humanize(c.name).toLowerCase(), c.name]));
  const column = (label?: unknown) => (typeof label === 'string' ? byLabel.get(label.trim().toLowerCase()) : undefined);
  const config = chart.config as {
    type?: string;
    data?: { datasets?: { label?: string }[] };
    options?: { scales?: Record<string, { title?: { text?: string } }> };
  };
  const datasets = config.data?.datasets ?? [];
  const scales = config.options?.scales ?? {};

  if (config.type === 'pie' || config.type === 'doughnut') {
    // Slices are values of the label column, so only the shape can name the fields.
    const label = columns.find((c) => c.type !== 'number');
    const measure = columns.find((c) => c.type === 'number');
    return label && measure ? { chartType: chart.chartType, x: label.name, y: measure.name } : undefined;
  }

  const x = column(scales['x']?.title?.text);
  const yTitle = scales['y']?.title?.text;
  if (!x || !yTitle) return undefined;
  const seriesColumns = datasets.map((d) => column(d.label)).filter((c): c is string => !!c);
  const y = column(yTitle);

  if (seriesColumns.length > 1 && seriesColumns.length === datasets.length) {
    return { chartType: chart.chartType, x, y: seriesColumns }; // one series per measure
  }
  if (!y) return undefined;
  if (datasets.length > 1) {
    // Several series that are not columns are the values of a colour column.
    const color = columns.find((c) => c.name !== x && c.name !== y && c.type !== 'number');
    return color ? { chartType: chart.chartType, x, y, color: color.name } : undefined;
  }
  return { chartType: chart.chartType, x, y };
}

function view(chart: DashboardChart): ChartView {
  return {
    id: chart.id,
    title: chart.title,
    chartType: chart.chartType,
    config: chart.config,
    query: chart.query,
    datasourceId: chart.datasourceId,
    datasourceName: chart.datasource?.name,
    datasourceType: chart.datasource?.type,
    position: chart.position,
    x: chart.x,
    y: chart.y,
    width: chart.width,
    height: chart.height,
    lastRefreshedAt: chart.lastRefreshedAt,
    lastError: chart.lastError,
  };
}
