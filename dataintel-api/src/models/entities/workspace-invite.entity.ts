import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Tenant } from './tenant.entity';
import { User } from './user.entity';
import { WorkspaceRole } from './workspace-member.entity';

/**
 * An invitation to a workspace. Its link is emailed to the invited address and shown to
 * nobody else, not even the inviter: whoever holds it has proved the email is theirs.
 */
@Entity('workspace_invite')
@Index('uq_workspace_invite_token', ['tokenHash'], { unique: true })
@Index('uq_workspace_invite_email', ['tenantId', 'email'], { unique: true })
export class WorkspaceInvite {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tenant_id', type: 'int' })
  tenantId: number;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id', foreignKeyConstraintName: 'fk_workspace_invite_tenant_id' })
  tenant?: Tenant;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ type: 'enum', enum: WorkspaceRole })
  role: WorkspaceRole;

  @Column({ name: 'token_hash', type: 'char', length: 64, select: false })
  tokenHash: string;

  @Column({ name: 'invited_by', type: 'int' })
  invitedBy: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'invited_by', foreignKeyConstraintName: 'fk_workspace_invite_invited_by' })
  inviter?: User;

  @Column({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;

  @Column({ name: 'expires_at', type: 'datetime', precision: 3 })
  expiresAt: Date;
}
