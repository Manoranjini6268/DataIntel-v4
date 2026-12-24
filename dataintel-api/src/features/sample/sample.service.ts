import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Not, Repository } from 'typeorm';
import type { AuthContext } from '../../common/auth/auth-context';
import { RateLimiter } from '../../common/auth/rate-limiter';
import { encrypt } from '../../common/crypto';
import { AuthSession } from '../../models/entities/auth-session.entity';
import { ChatConversation } from '../../models/entities/chat-conversation.entity';
import { ChatMessage, ChatMessageRole } from '../../models/entities/chat-message.entity';
import { DashboardChart } from '../../models/entities/dashboard-chart.entity';
import { Datasource, DatasourceStatus, DatasourceType } from '../../models/entities/datasource.entity';
import { Tenant } from '../../models/entities/tenant.entity';
import { User } from '../../models/entities/user.entity';
import { WorkspaceInvite } from '../../models/entities/workspace-invite.entity';
import { WorkspaceMember, WorkspaceRole } from '../../models/entities/workspace-member.entity';
import { AuditService } from '../auth/audit.service';
import { AuthService } from '../auth/auth.service';
import { SessionService } from '../auth/session.service';
import { ChartCompilerService } from '../chat/agent/chart-compiler.service';
import type { ChatToolCall, StoredResult } from '../chat/agent/chat-agent-context';
import { DashboardService } from '../dashboard/dashboard.service';
import { EngineClient } from '../engine/engine.client';
import { SampleConfig, sampleConfig } from './sample-config';
import { SAMPLE_CHAT, SAMPLE_DASHBOARD, SAMPLE_DATASOURCE, SAMPLE_NAME, SAMPLE_STORY, SampleTurn } from './sample-story';

const HOUR = 3_600_000;

/**
 * Getting started: a private workspace of made-up data to try, and how far a real one has
 * been set up. The sample's answers come from the same engine and chart compiler as any
 * other, so what it shows is what people get from their own data.
 */
@Injectable()
export class SampleService {
  private readonly logger = new Logger(SampleService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
    private readonly engine: EngineClient,
    private readonly compiler: ChartCompilerService,
    private readonly dashboards: DashboardService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /** What this workspace has done so far, read from what is in it. */
  async progress({ tenantId, userId }: AuthContext) {
    const m = this.db.manager;
    const [connected, asked, pinned, members, invites] = await Promise.all([
      m.existsBy(Datasource, { tenantId, status: DatasourceStatus.CONNECTED }),
      m.existsBy(ChatConversation, { tenantId, userId, datasourceId: Not(IsNull()) }),
      m.existsBy(DashboardChart, { dashboard: { tenantId } }),
      m.countBy(WorkspaceMember, { tenantId }),
      m.countBy(WorkspaceInvite, { tenantId }),
    ]);
    return { sampleAvailable: !!sampleConfig(), steps: { connected, asked, pinned, invited: members > 1 || invites > 0 } };
  }

  /** Moves the browser into the user's sample workspace, making it the first time. */
  async open(auth: AuthContext) {
    const config = sampleConfig();
    if (!config) throw new NotFoundException({ code: 'ERR_NO_SAMPLE', message: 'This server has no sample data.' });
    let tenantId = await this.sampleOf(auth.userId);
    if (!tenantId) {
      this.limiter.consume(`sample:${auth.userId}`, 10, HOUR);
      tenantId = await this.create(auth, config);
    }
    await this.sessions.moveTo(auth.sessionId, tenantId);
    const chat = await this.db.manager.findOne(ChatConversation, { where: { tenantId, userId: auth.userId, title: SAMPLE_CHAT }, select: { id: true } });
    return { conversationId: chat?.id ?? null };
  }

  /** Deletes the user's sample and returns every browser that was in it to a workspace of their own. */
  async remove(auth: AuthContext) {
    const tenantId = await this.sampleOf(auth.userId);
    if (!tenantId) throw new NotFoundException({ code: 'ERR_NF_SAMPLE', message: 'You have no sample workspace.' });
    const home = await this.homeOf(auth.userId);
    const source = await this.db.manager.findOneBy(Datasource, { tenantId });
    await this.db.transaction(async (manager) => {
      await manager.update(AuthSession, { userId: auth.userId, tenantId }, { tenantId: home });
      await manager.delete(Tenant, { id: tenantId, isSample: true });
    });
    if (source) await this.engine.forget({ tenantId, sourceId: source.id }).catch(() => undefined);
    await this.audit.record('sample.deleted', { ...auth, tenantId: home });
    return { deleted: true };
  }

  /** Back to the user's own workspace, keeping the sample. */
  async leave(auth: AuthContext) {
    await this.sessions.moveTo(auth.sessionId, await this.homeOf(auth.userId));
    return { left: true };
  }

  private async create(auth: AuthContext, config: SampleConfig): Promise<number> {
    const { tenantId, datasourceId, existing } = await this.db.transaction(async (manager) => {
      // Locked so two clicks make one sample.
      const user = await manager.findOneOrFail(User, { where: { id: auth.userId }, lock: { mode: 'pessimistic_write' } });
      const made = await manager.findOne(WorkspaceMember, { where: { userId: user.id, tenant: { isSample: true } } });
      if (made) return { tenantId: made.tenantId, datasourceId: 0, existing: true };
      const tenant = await manager.save(manager.create(Tenant, { name: SAMPLE_NAME, isSample: true }));
      await manager.insert(WorkspaceMember, { tenantId: tenant.id, userId: user.id, role: WorkspaceRole.OWNER, createdAt: new Date() });
      const source = await manager.save(
        manager.create(Datasource, {
          tenantId: tenant.id, name: SAMPLE_DATASOURCE, type: DatasourceType.MYSQL, host: config.host, port: config.port, databaseName: config.database,
          username: config.user, passwordEncrypted: encrypt(config.password), status: DatasourceStatus.CONNECTED, lastTestedAt: new Date(),
        }),
      );
      return { tenantId: tenant.id, datasourceId: source.id, existing: false };
    });
    if (existing) return tenantId;
    try {
      await this.fill(tenantId, auth.userId, datasourceId);
    } catch (err) {
      this.logger.error(`Could not fill the sample workspace: ${err instanceof Error ? err.message : err}`);
      await this.db.manager.delete(Tenant, { id: tenantId, isSample: true });
      throw new ServiceUnavailableException({ code: 'ERR_SAMPLE_FAILED', message: 'The sample could not be opened just now. Try again in a minute.' });
    }
    await this.audit.record('sample.created', { ...auth, tenantId });
    return tenantId;
  }

  /** A finished chat and a dashboard pinned from it, from real queries. */
  private async fill(tenantId: number, userId: number, datasourceId: number): Promise<void> {
    const m = this.db.manager;
    const answered = await Promise.all(SAMPLE_STORY.map((turn) => this.answer(turn, tenantId, datasourceId)));
    const chat = await m.save(m.create(ChatConversation, { tenantId, userId, datasourceId, title: SAMPLE_CHAT }));
    const board = await this.dashboards.create(tenantId, SAMPLE_DASHBOARD);
    for (const [i, { content, toolCalls }] of answered.entries()) {
      // One at a time: messages are read back in the order they were written.
      await m.save(m.create(ChatMessage, { conversationId: chat.id, role: ChatMessageRole.USER, content: { message: SAMPLE_STORY[i].question, datasourceId } }));
      const reply = await m.save(m.create(ChatMessage, { conversationId: chat.id, role: ChatMessageRole.ASSISTANT, content, toolCalls }));
      await this.dashboards.pin({ tenantId, userId }, board.id, reply.id, 0);
    }
  }

  private async answer(turn: SampleTurn, tenantId: number, datasourceId: number) {
    const results = new Map<string, StoredResult>();
    const toolCalls: ChatToolCall[] = [];
    for (const [i, { sql, purpose }] of turn.queries.entries()) {
      const id = `r${i + 1}`;
      const result = await this.engine.runQuery({ tenantId, sourceId: datasourceId }, sql);
      results.set(id, { id, query: sql, purpose, result });
      toolCalls.push({ id: `q${i + 1}`, toolName: 'datasource_run_query', status: 'SUCCESS', args: { purpose }, durationMs: result.durationMs, rowCount: result.rowCount, truncated: result.truncated, executedQuery: sql, resultId: id });
    }
    const message = turn.answer(...[...results.values()].map((r) => r.result.rows));
    const content = this.compiler.toClientContent({ message, tables: turn.tables, charts: turn.charts, followUps: turn.followUps }, results, turn.question);
    if (!content.charts?.length) throw new Error(`"${turn.question}" drew no chart`);
    return { content: { ...content, datasourceId }, toolCalls };
  }

  private async sampleOf(userId: number): Promise<number | undefined> {
    return (await this.members.findOne({ where: { userId, tenant: { isSample: true } } }))?.tenantId;
  }

  private async homeOf(userId: number): Promise<number> {
    const own = await this.members.findOne({ where: { userId, tenant: { isSample: false } }, order: { id: 'ASC' } });
    return (own ?? (await this.auth.ownWorkspace(userId))).tenantId;
  }
}
