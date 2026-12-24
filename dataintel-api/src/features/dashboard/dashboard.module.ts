import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Dashboard } from '../../models/entities/dashboard.entity';
import { DashboardChart } from '../../models/entities/dashboard-chart.entity';
import { ChatMessage } from '../../models/entities/chat-message.entity';
import { ChatConversation } from '../../models/entities/chat-conversation.entity';
import { ChartCompilerService } from '../chat/agent/chart-compiler.service';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [TypeOrmModule.forFeature([Dashboard, DashboardChart, ChatMessage, ChatConversation])],
  controllers: [DashboardController],
  providers: [DashboardService, ChartCompilerService],
  exports: [DashboardService],
})
export class DashboardModule {}
