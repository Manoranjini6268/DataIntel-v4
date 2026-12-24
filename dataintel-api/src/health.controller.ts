import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Public } from './common/auth/auth-context';
import { agentModel, providerKeyName } from './features/chat/agent/model.constant';
import { EngineClient } from './features/engine/engine.client';

@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly engine: EngineClient,
  ) {}

  /** For uptime checks: open to anyone, so it says nothing about the setup. */
  @Public()
  @Get()
  status() {
    return { status: 'ok', database: this.db.isInitialized };
  }

  @Get('details')
  async details() {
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
