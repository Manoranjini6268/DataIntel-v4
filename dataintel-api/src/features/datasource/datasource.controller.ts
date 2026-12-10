import { Body, Controller, Delete, Get, Param, ParseBoolPipe, ParseIntPipe, Patch, Post, Query, DefaultValuePipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DatasourceService } from './datasource.service';
import { TenantId } from '../../common/tenant/tenant';
import { CreateDatasourceDto, TestConnectionDto, UpdateDatasourceDto } from './dtos/datasource.dto';

@ApiTags('Datasources')
@Controller('datasources')
export class DatasourceController {
  constructor(private readonly datasources: DatasourceService) {}

  @Get()
  @ApiOperation({ summary: 'List datasources' })
  list(@TenantId() tenantId: number) {
    return this.datasources.list(tenantId);
  }

  @Post()
  @ApiOperation({ summary: 'Add a MySQL or Elasticsearch datasource; it is tested as it is saved' })
  create(@TenantId() tenantId: number, @Body() dto: CreateDatasourceDto) {
    return this.datasources.create(tenantId, dto);
  }

  @Post('test')
  @ApiOperation({ summary: 'Test connection details without saving them' })
  testUnsaved(@TenantId() tenantId: number, @Body() dto: TestConnectionDto) {
    return this.datasources.testUnsaved(tenantId, dto);
  }

  @Get(':id')
  get(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number) {
    return this.datasources.get(tenantId, id);
  }

  @Patch(':id')
  update(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDatasourceDto) {
    return this.datasources.update(tenantId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a datasource and its conversations' })
  remove(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number) {
    return this.datasources.remove(tenantId, id);
  }

  @Post(':id/test')
  @ApiOperation({ summary: 'Test a saved datasource and record the result' })
  test(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number) {
    return this.datasources.test(tenantId, id);
  }

  @Get(':id/schema')
  @ApiOperation({ summary: 'The semantic model (manifest) the engine compiled for this datasource' })
  schema(
    @TenantId() tenantId: number,
    @Param('id', ParseIntPipe) id: number,
    @Query('refresh', new DefaultValuePipe(false), ParseBoolPipe) refresh: boolean,
  ) {
    return this.datasources.schema(tenantId, id, refresh);
  }
}
