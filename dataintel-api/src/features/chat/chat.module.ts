import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatConversation } from '../../models/entities/chat-conversation.entity';
import { ChatMessage } from '../../models/entities/chat-message.entity';
import { DatasourceModule } from '../datasource/datasource.module';
import { TracingModule } from '../tracing/tracing.module';
import { ChatController } from './chat.controller';
import { GeneralChatService } from './agent/general-chat.service';
import { ChatService } from './chat.service';
import { ChatUsageService } from './chat-usage.service';
import { DatasourceAgentService } from './agent/datasource-agent.service';
import { ChartCompilerService } from './agent/chart-compiler.service';

@Module({
  imports: [TypeOrmModule.forFeature([ChatConversation, ChatMessage]), DatasourceModule, TracingModule],
  controllers: [ChatController],
  providers: [ChatService, ChatUsageService, DatasourceAgentService, GeneralChatService, ChartCompilerService],
})
export class ChatModule {}
