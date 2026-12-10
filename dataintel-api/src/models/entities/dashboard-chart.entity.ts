import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Dashboard } from './dashboard.entity';
import { Datasource } from './datasource.entity';
import type { ChartSpec } from '../../features/chat/agent/chat-agent-context';

/**
 * A chart pinned from a chat answer. It keeps the query and the spec it was drawn from,
 * not just a picture: refreshing re-runs the query through the engine and draws the
 * chart again from the rows it returns now. `config` is the last drawing.
 */
@Entity('dashboard_chart')
@Index('idx_dashboard_chart_dashboard_position', ['dashboardId', 'position'])
export class DashboardChart {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'dashboard_id', type: 'int' })
  dashboardId: number;

  @ManyToOne(() => Dashboard, (dashboard) => dashboard.charts, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dashboard_id', foreignKeyConstraintName: 'fk_dashboard_chart_dashboard_id' })
  dashboard?: Dashboard;

  @Column({ name: 'datasource_id', type: 'int' })
  datasourceId: number;

  @ManyToOne(() => Datasource, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'datasource_id', foreignKeyConstraintName: 'fk_dashboard_chart_datasource_id' })
  datasource?: Datasource;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ name: 'chart_type', type: 'varchar', length: 60 })
  chartType: string;

  /** The SQL behind the chart, as the engine ran it. */
  @Column({ type: 'text' })
  query: string;

  /** Fields the chart was drawn from; null for a chart pinned before specs were recorded. */
  @Column({ type: 'json', nullable: true })
  spec: ChartSpec | null;

  /** The Chart.js configuration from the last successful drawing. */
  @Column({ type: 'json' })
  config: Record<string, unknown>;

  @Column({ type: 'int', default: 0 })
  position: number;

  /** Its left column on the 12-column grid, from 0. */
  @Column({ name: 'grid_x', type: 'int', default: 0 })
  x: number;

  /** Its top row on the grid, from 0. */
  @Column({ name: 'grid_y', type: 'int', default: 0 })
  y: number;

  /** Columns it spans on the dashboard's 12-column grid. */
  @Column({ type: 'int', default: 6 })
  width: number;

  /** Rows it spans; each row is a fixed height in the UI. */
  @Column({ type: 'int', default: 5 })
  height: number;

  /** The answer it was pinned from, so chat can show it as pinned. */
  @Column({ name: 'source_message_id', type: 'int', nullable: true })
  sourceMessageId: number | null;

  @Column({ name: 'source_chart_index', type: 'int', nullable: true })
  sourceChartIndex: number | null;

  @Column({ name: 'last_refreshed_at', type: 'timestamp', nullable: true })
  lastRefreshedAt: Date | null;

  @Column({ name: 'last_error', type: 'varchar', length: 1000, nullable: true })
  lastError: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
