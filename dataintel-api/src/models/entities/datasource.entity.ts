import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Tenant } from './tenant.entity';

export enum DatasourceType {
  MYSQL = 'MYSQL',
  ELASTICSEARCH = 'ELASTICSEARCH',
}

export enum DatasourceStatus {
  CONNECTED = 'CONNECTED',
  FAILED = 'FAILED',
  UNTESTED = 'UNTESTED',
}

/**
 * A connection the user added through the UI.
 *
 * MySQL: host + port + database. Elasticsearch: `host` is the node URL
 * (http://localhost:9200) and `database` the index pattern the agent may read (`*` for
 * every non-system index).
 */
@Entity('datasource')
@Index('idx_datasource_tenant', ['tenantId'])
export class Datasource {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tenant_id', type: 'int' })
  tenantId: number;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id', foreignKeyConstraintName: 'fk_datasource_tenant_id' })
  tenant?: Tenant;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'enum', enum: DatasourceType })
  type: DatasourceType;

  @Column({ type: 'varchar', length: 500 })
  host: string;

  @Column({ type: 'int', nullable: true })
  port: number | null;

  @Column({ name: 'database_name', type: 'varchar', length: 255, nullable: true })
  databaseName: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  username: string | null;

  /** AES-256-CTR `{iv, content}` JSON, see common/crypto.ts. Never returned by the API. */
  @Column({ name: 'password_encrypted', type: 'text', nullable: true, select: false })
  passwordEncrypted: string | null;

  @Column({ name: 'use_ssl', type: 'boolean', default: false })
  useSsl: boolean;

  @Column({ type: 'enum', enum: DatasourceStatus, default: DatasourceStatus.UNTESTED })
  status: DatasourceStatus;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError: string | null;

  @Column({ name: 'last_tested_at', type: 'timestamp', nullable: true })
  lastTestedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
