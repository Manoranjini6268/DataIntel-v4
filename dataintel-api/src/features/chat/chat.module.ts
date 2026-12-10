import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatConversation } from '../../models/entities/chat-conversation.entity';
import { ChatMessage } from '../../models/entities/chat-message.entity';
import { DatasourceModule } from '../datasource/datasource.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { DatasourceAgentService } from './agent/datasource-agent.service';
import { ChartCompilerService } from './agent/chart-compiler.service';

@Module({
  imports: [TypeOrmModule.forFeature([ChatConversation, ChatMessage]), DatasourceModule],
  controllers: [ChatController],
  providers: [ChatService, DatasourceAgentService, ChartCompilerService],
})
export class ChatModule {}
