import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from './models/entities/tenant.entity';
import { Datasource } from './models/entities/datasource.entity';
import { ChatConversation } from './models/entities/chat-conversation.entity';
import { ChatMessage } from './models/entities/chat-message.entity';
import { Init1765350000000 } from './database/migrations/1765350000000-Init';
import { DatasourceModule } from './features/datasource/datasource.module';
import { ChatModule } from './features/chat/chat.module';
import { HealthController } from './health.controller';
import { EngineModule } from './features/engine/engine.module';
import { TenantMiddleware } from './common/tenant/tenant';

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
        entities: [Tenant, Datasource, ChatConversation, ChatMessage],
        // Schema changes go through migrations, never synchronize: a column renamed in an
        // entity would otherwise drop the data behind it.
        migrations: [Init1765350000000],
        migrationsRun: true,
        synchronize: false,
        timezone: 'Z',
      }),
    }),
    EngineModule,
    DatasourceModule,
    ChatModule,
  ],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Every route acts for a tenant; see common/tenant for where auth will plug in.
    consumer.apply(TenantMiddleware).forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
