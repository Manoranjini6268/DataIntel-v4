import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Datasource } from '../../models/entities/datasource.entity';
import { DatasourceController } from './datasource.controller';
import { DatasourceService } from './datasource.service';

@Module({
  imports: [TypeOrmModule.forFeature([Datasource])],
  controllers: [DatasourceController],
  providers: [DatasourceService],
  exports: [DatasourceService],
})
export class DatasourceModule {}
