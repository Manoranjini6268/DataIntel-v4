import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WorkspaceMember } from '../../models/entities/workspace-member.entity';
import { ChartCompilerService } from '../chat/agent/chart-compiler.service';
import { DashboardModule } from '../dashboard/dashboard.module';
import { SampleController } from './sample.controller';
import { SampleService } from './sample.service';

@Module({
  imports: [TypeOrmModule.forFeature([WorkspaceMember]), DashboardModule],
  controllers: [SampleController],
  providers: [SampleService, ChartCompilerService],
})
export class SampleModule {}
