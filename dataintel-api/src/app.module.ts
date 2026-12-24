import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from './models/entities/tenant.entity';
import { Datasource } from './models/entities/datasource.entity';
import { ChatConversation } from './models/entities/chat-conversation.entity';
import { ChatMessage } from './models/entities/chat-message.entity';
import { Init1765350000000 } from './database/migrations/1765350000000-Init';
import { Dashboards1765360000000 } from './database/migrations/1765360000000-Dashboards';
import { DashboardChartSize1765370000000 } from './database/migrations/1765370000000-DashboardChartSize';
import { DashboardChartPlacement1765380000000 } from './database/migrations/1765380000000-DashboardChartPlacement';
import { GeneralChat1765390000000 } from './database/migrations/1765390000000-GeneralChat';
import { Dashboard } from './models/entities/dashboard.entity';
import { DashboardChart } from './models/entities/dashboard-chart.entity';
import { DashboardModule } from './features/dashboard/dashboard.module';
import { DatasourceModule } from './features/datasource/datasource.module';
import { ChatModule } from './features/chat/chat.module';
import { HealthController } from './health.controller';
import { EngineModule } from './features/engine/engine.module';
import { AuthModule } from './features/auth/auth.module';
import { Accounts1766570000000 } from './database/migrations/1766570000000-Accounts';
import { Invites1766580000000 } from './database/migrations/1766580000000-Invites';
import { SampleWorkspace1766590000000 } from './database/migrations/1766590000000-SampleWorkspace';
import { SampleModule } from './features/sample/sample.module';
import { WorkspaceInvite } from './models/entities/workspace-invite.entity';
import { WorkspaceModule } from './features/workspace/workspace.module';
import { User } from './models/entities/user.entity';
import { WorkspaceMember } from './models/entities/workspace-member.entity';
import { AuthSession } from './models/entities/auth-session.entity';
import { AuthChallenge } from './models/entities/auth-challenge.entity';
import { AuditEvent } from './models/entities/audit-event.entity';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: 'mysql',
        host: process.env.DB_HOST ?? 'localhost',
        port: Number(process.env.DB_PORT ?? 3306),
        username: process.env.DB_USER ?? 'root',
        password: process.env.DB_PASSWORD ?? '',
        database: process.env.DB_NAME ?? 'dataintel_v4',
        entities: [Tenant, Datasource, ChatConversation, ChatMessage, Dashboard, DashboardChart, User, WorkspaceMember, AuthSession, AuthChallenge, AuditEvent, WorkspaceInvite],
        // Schema changes go through migrations, never synchronize: a column renamed in an
        // entity would otherwise drop the data behind it.
        migrations: [Init1765350000000, Dashboards1765360000000, DashboardChartSize1765370000000, DashboardChartPlacement1765380000000, GeneralChat1765390000000, Accounts1766570000000, Invites1766580000000, SampleWorkspace1766590000000],
        migrationsRun: true,
        synchronize: false,
        timezone: 'Z',
      }),
    }),
    AuthModule,
    WorkspaceModule,
    EngineModule,
    DatasourceModule,
    ChatModule,
    DashboardModule,
    SampleModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
