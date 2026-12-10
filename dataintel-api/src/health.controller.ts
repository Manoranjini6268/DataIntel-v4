import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { agentModel, providerKeyName } from './features/chat/agent/model.constant';
import { EngineClient } from './features/engine/engine.client';

@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly engine: EngineClient,
  ) {}

  @Get()
  async health() {
    const { model } = agentModel();
    const keyName = providerKeyName(model);
    return {
      status: 'ok',
      database: this.db.isInitialized,
      engine: await this.engine.health(),
      agent: { model, apiKeyConfigured: Boolean(process.env[keyName]) },
    };
  }
}
