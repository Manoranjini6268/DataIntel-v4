import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A security-relevant event: sign-ins, password changes, datasource changes. */
@Entity('audit_event')
@Index('idx_audit_event_tenant', ['tenantId', 'createdAt'])
export class AuditEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tenant_id', type: 'int', nullable: true })
  tenantId: number | null;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @Column({ type: 'varchar', length: 60 })
  action: string;

  @Column({ type: 'varchar', length: 255, default: '' })
  detail: string;

  @Column({ type: 'varchar', length: 64, default: '' })
  ip: string;

  @Column({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;
}
