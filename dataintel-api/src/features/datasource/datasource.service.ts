import { BadGatewayException, BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Datasource, DatasourceStatus, DatasourceType } from '../../models/entities/datasource.entity';
import { encrypt } from '../../common/crypto';
import type { AuthContext } from '../../common/auth/auth-context';
import { AuditService } from '../auth/audit.service';
import { EngineClient } from '../engine/engine.client';
import { ConnectionTestResult, EngineError, Manifest } from '../engine/engine.types';
import { ConnectionDto, CreateDatasourceDto, TestConnectionDto, UpdateDatasourceDto } from './dtos/datasource.dto';

/**
 * Datasource management. The rows live here; reaching a datasource — testing it,
 * reading its schema — is the engine's job, asked by tenant and id.
 */
@Injectable()
export class DatasourceService {
  constructor(
    @InjectRepository(Datasource) private readonly repo: Repository<Datasource>,
    private readonly engine: EngineClient,
    private readonly audit: AuditService,
  ) {}

  list(tenantId: number): Promise<Datasource[]> {
    return this.repo.find({ where: { tenantId }, order: { createdAt: 'DESC' } });
  }

  async get(tenantId: number, id: number): Promise<Datasource> {
    const datasource = await this.repo.findOne({ where: { id, tenantId } });
    if (!datasource) throw new NotFoundException({ code: 'ERR_NF_DATASOURCE', message: 'Datasource not found' });
    return datasource;
  }

  async create(auth: AuthContext, dto: CreateDatasourceDto): Promise<Datasource> {
    const { tenantId } = auth;
    this.validateShape(dto);
    const saved = await this.repo.save(
      this.repo.create({
        tenantId,
        name: dto.name.trim(),
        type: dto.type,
        host: dto.host.trim(),
        port: dto.port ?? defaultPort(dto.type),
        databaseName: dto.databaseName?.trim() || (dto.type === DatasourceType.ELASTICSEARCH ? '*' : null),
        username: dto.username?.trim() || null,
        passwordEncrypted: dto.password ? encrypt(dto.password) : null,
        useSsl: dto.useSsl ?? false,
      }),
    );
    await this.audit.record('datasource.created', auth, saved.name);
    await this.test(tenantId, saved.id);
    return this.get(tenantId, saved.id);
  }

  async update(auth: AuthContext, id: number, dto: UpdateDatasourceDto): Promise<Datasource> {
    const { tenantId } = auth;
    const current = await this.get(tenantId, id);
    const next = { ...current, ...stripUndefined(dto) };
    this.validateShape(next);
    if (!dto.password) await this.assertSameServer(current, next);
    await this.repo.update(
      { id, tenantId },
      {
        name: next.name,
        type: next.type,
        host: next.host,
        port: next.port,
        databaseName: next.databaseName,
        username: next.username,
        useSsl: next.useSsl,
        // An empty password on edit keeps the stored one.
        ...(dto.password ? { passwordEncrypted: encrypt(dto.password) } : {}),
        status: DatasourceStatus.UNTESTED,
      },
    );
    await this.audit.record('datasource.updated', auth, next.name);
    await this.test(tenantId, id);
    return this.get(tenantId, id);
  }

  async remove(auth: AuthContext, id: number): Promise<{ deleted: true }> {
    const { tenantId } = auth;
    const { name } = await this.get(tenantId, id);
    await this.repo.delete({ id, tenantId });
    await this.audit.record('datasource.deleted', auth, name);
    // Its manifest and vectors are dropped too; a failure here leaves only orphaned index rows.
    await this.engine.forget({ tenantId, sourceId: id }).catch(() => undefined);
    return { deleted: true };
  }

  /** Tests a saved datasource through the engine and records the outcome on it. */
  async test(tenantId: number, id: number): Promise<ConnectionTestResult> {
    await this.get(tenantId, id);
    let result: ConnectionTestResult;
    try {
      result = await this.engine.testSaved({ tenantId, sourceId: id });
    } catch (err) {
      result = { ok: false, message: err instanceof EngineError ? err.body.message : String(err) };
    }
    await this.repo.update(
      { id, tenantId },
      {
        status: result.ok ? DatasourceStatus.CONNECTED : DatasourceStatus.FAILED,
        lastError: result.ok ? null : (result.message ?? 'Connection failed'),
        lastTestedAt: new Date(),
      },
    );
    return result;
  }

  /** Tests a connection form before it is saved. */
  async testUnsaved(tenantId: number, dto: TestConnectionDto): Promise<ConnectionTestResult> {
    this.validateShape(dto);
    if (dto.datasourceId) {
      const saved = await this.get(tenantId, dto.datasourceId);
      if (!dto.password) await this.assertSameServer(saved, { ...dto, port: dto.port ?? defaultPort(dto.type), useSsl: dto.useSsl ?? false });
    }
    try {
      return await this.engine.testConnection({
        tenantId,
        type: dto.type,
        host: dto.host.trim(),
        port: dto.port ?? defaultPort(dto.type),
        database: dto.databaseName?.trim() || null,
        username: dto.username?.trim() || null,
        password: dto.password || null,
        useSsl: dto.useSsl ?? false,
        ...(dto.datasourceId ? { sourceId: dto.datasourceId } : {}),
      });
    } catch (err) {
      return { ok: false, message: err instanceof EngineError ? err.body.message : String(err) };
    }
  }

  /** The datasource's semantic model, as the engine compiled it. */
  async schema(tenantId: number, id: number, refresh = false): Promise<Manifest> {
    await this.get(tenantId, id);
    try {
      return await this.engine.manifest({ tenantId, sourceId: id }, refresh);
    } catch (err) {
      if (err instanceof EngineError) {
        throw new BadGatewayException({ code: `ERR_ENGINE_${err.body.code}`, message: err.body.message });
      }
      throw err;
    }
  }

  /**
   * A stored password only ever goes back to the server it was entered for. Without this,
   * pointing a saved datasource at another host would hand that host the password.
   */
  private async assertSameServer(saved: Datasource, next: Pick<Datasource, 'type' | 'host' | 'port' | 'useSsl'>): Promise<void> {
    const unchanged =
      saved.type === next.type && saved.host === next.host.trim() && saved.port === next.port && (!saved.useSsl || next.useSsl);
    if (unchanged) return;
    const stored = await this.repo.findOne({ where: { id: saved.id }, select: { id: true, passwordEncrypted: true } });
    if (stored?.passwordEncrypted) {
      throw new BadRequestException({ code: 'ERR_PASSWORD_REQUIRED', message: 'Enter the password again: the server address or its security settings changed.' });
    }
  }

  private validateShape(dto: Pick<ConnectionDto, 'type'> & { databaseName?: string | null }): void {
    if (dto.type === DatasourceType.MYSQL && !dto.databaseName?.trim()) {
      throw new BadRequestException({ code: 'ERR_DATABASE_REQUIRED', message: 'A MySQL datasource needs a database name.' });
    }
  }
}

function defaultPort(type: DatasourceType): number {
  return type === DatasourceType.MYSQL ? 3306 : 9200;
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
