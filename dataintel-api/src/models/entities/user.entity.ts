import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A person. The row is created only once their email is verified, so every user here has
 * proved they own the address. A user belongs to workspaces (tenants) through
 * {@link WorkspaceMember}.
 */
@Entity('app_user')
@Index('uq_app_user_email', ['email'], { unique: true })
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  /** Trimmed and lower-cased before it is stored or looked up. */
  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  /** scrypt, see common/auth/password.ts. Never selected unless asked for. */
  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash: string;

  @Column({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;
}
