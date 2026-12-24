import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditEvent } from '../../models/entities/audit-event.entity';

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@InjectRepository(AuditEvent) private readonly events: Repository<AuditEvent>) {}

  /** Records an event. It never fails the action being recorded; a lost record is logged. */
  async record(action: string, who: { tenantId?: number | null; userId?: number | null; ip?: string }, detail = ''): Promise<void> {
    try {
      await this.events.insert({
        action,
        detail: detail.slice(0, 255),
        tenantId: who.tenantId ?? null,
        userId: who.userId ?? null,
        ip: who.ip ?? '',
        createdAt: new Date(),
      });
    } catch (err) {
      this.logger.error(`Audit event "${action}" was not recorded: ${(err as Error).message}`);
    }
  }
}
