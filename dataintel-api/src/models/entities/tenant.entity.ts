import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A tenant. Datasources and conversations belong to one; the engine resolves a
 * datasource only within the tenant it is given. In the UI a tenant is a workspace. One
 * (id 1) is seeded, and the first account to register takes it over.
 */
@Entity('tenant')
export class Tenant {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  /** The made-up shop someone is trying out, private to them. See features/sample. */
  @Column({ name: 'is_sample', type: 'boolean', default: false })
  isSample: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
