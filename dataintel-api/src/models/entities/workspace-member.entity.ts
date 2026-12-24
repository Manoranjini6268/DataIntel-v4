import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Tenant } from './tenant.entity';
import { User } from './user.entity';

export enum WorkspaceRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MEMBER = 'MEMBER',
}

/** A user's place in a workspace. A workspace is a tenant: they are the same row. */
@Entity('workspace_member')
@Index('uq_workspace_member', ['tenantId', 'userId'], { unique: true })
export class WorkspaceMember {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tenant_id', type: 'int' })
  tenantId: number;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id', foreignKeyConstraintName: 'fk_workspace_member_tenant_id' })
  tenant?: Tenant;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_workspace_member_user_id' })
  user?: User;

  @Column({ type: 'enum', enum: WorkspaceRole })
  role: WorkspaceRole;

  @Column({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;
}
