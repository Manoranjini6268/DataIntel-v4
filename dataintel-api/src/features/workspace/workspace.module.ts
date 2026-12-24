import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../../models/entities/tenant.entity';
import { User } from '../../models/entities/user.entity';
import { WorkspaceInvite } from '../../models/entities/workspace-invite.entity';
import { WorkspaceMember } from '../../models/entities/workspace-member.entity';
import { MailModule } from '../mail/mail.module';
import { InviteController, WorkspaceController } from './workspace.controller';
import { WorkspaceService } from './workspace.service';

@Module({
  imports: [TypeOrmModule.forFeature([Tenant, User, WorkspaceMember, WorkspaceInvite]), MailModule],
  controllers: [WorkspaceController, InviteController],
  providers: [WorkspaceService],
})
export class WorkspaceModule {}
