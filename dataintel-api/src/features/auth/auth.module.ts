import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RateLimiter } from '../../common/auth/rate-limiter';
import { SessionGuard } from '../../common/auth/session.guard';
import { AuditEvent } from '../../models/entities/audit-event.entity';
import { AuthChallenge } from '../../models/entities/auth-challenge.entity';
import { AuthSession } from '../../models/entities/auth-session.entity';
import { User } from '../../models/entities/user.entity';
import { WorkspaceMember } from '../../models/entities/workspace-member.entity';
import { MailModule } from '../mail/mail.module';
import { AuditService } from './audit.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ChallengeService } from './challenge.service';
import { SessionService } from './session.service';

/** Accounts and sessions. Its guard covers every route of the API. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([User, WorkspaceMember, AuthSession, AuthChallenge, AuditEvent]), MailModule],
  controllers: [AuthController],
  providers: [AuthService, ChallengeService, SessionService, AuditService, RateLimiter, { provide: APP_GUARD, useClass: SessionGuard }],
  exports: [AuditService, AuthService, SessionService, RateLimiter],
})
export class AuthModule {}
