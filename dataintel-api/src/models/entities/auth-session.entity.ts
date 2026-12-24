import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A signed-in browser. The cookie holds a random token and this row only its SHA-256, so
 * reading the table does not let anyone sign in. Ended sessions are kept (`revokedAt`),
 * which is how a sign-in from a new device is recognised.
 */
@Entity('auth_session')
@Index('uq_auth_session_token', ['tokenHash'], { unique: true })
@Index('idx_auth_session_user', ['userId'])
export class AuthSession {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  /** The workspace this browser is working in. */
  @Column({ name: 'tenant_id', type: 'int' })
  tenantId: number;

  @Column({ name: 'token_hash', type: 'char', length: 64 })
  tokenHash: string;

  @Column({ name: 'user_agent', type: 'varchar', length: 255, default: '' })
  userAgent: string;

  @Column({ type: 'varchar', length: 64, default: '' })
  ip: string;

  @Column({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;

  @Column({ name: 'last_seen_at', type: 'datetime', precision: 3 })
  lastSeenAt: Date;

  @Column({ name: 'expires_at', type: 'datetime', precision: 3 })
  expiresAt: Date;

  @Column({ name: 'revoked_at', type: 'datetime', precision: 3, nullable: true })
  revokedAt: Date | null;
}
