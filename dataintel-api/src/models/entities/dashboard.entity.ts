import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Tenant } from './tenant.entity';
import { DashboardChart } from './dashboard-chart.entity';

/** A board of charts pinned from chat answers. */
@Entity('dashboard')
@Index('idx_dashboard_tenant', ['tenantId'])
export class Dashboard {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tenant_id', type: 'int' })
  tenantId: number;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id', foreignKeyConstraintName: 'fk_dashboard_tenant_id' })
  tenant?: Tenant;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @OneToMany(() => DashboardChart, (chart) => chart.dashboard)
  charts?: DashboardChart[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
