import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

export enum ChallengePurpose {
  REGISTER = 'REGISTER',
  LOGIN = 'LOGIN',
  RESET = 'RESET',
}

/**
 * An emailed 6-digit code waiting to be entered. The random id goes to the browser that
 * asked and must come back with the code, so a code only works where it was requested.
 *
 * A registration keeps its details here until the code is confirmed: nobody can reserve,
 * or set a password on, an address they do not own.
 */
@Entity('auth_challenge')
@Index('idx_auth_challenge_expires', ['expiresAt'])
export class AuthChallenge {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ type: 'enum', enum: ChallengePurpose })
  purpose: ChallengePurpose;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  /** Null when no account has this email; the caller is never told. */
  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @Column({ type: 'json', nullable: true })
  registration: { name: string; workspaceName: string; passwordHash: string } | null;

  @Column({ name: 'code_hash', type: 'char', length: 64 })
  codeHash: string;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'int', default: 1 })
  sends: number;

  @Column({ name: 'last_sent_at', type: 'datetime', precision: 3 })
  lastSentAt: Date;

  @Column({ name: 'expires_at', type: 'datetime', precision: 3 })
  expiresAt: Date;

  @Column({ name: 'consumed_at', type: 'datetime', precision: 3, nullable: true })
  consumedAt: Date | null;
}
