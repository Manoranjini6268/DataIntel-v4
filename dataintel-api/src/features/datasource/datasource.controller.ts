import { applyDecorators, Body, Controller, Delete, Get, Param, ParseBoolPipe, ParseIntPipe, Patch, Post, Query, DefaultValuePipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DatasourceService } from './datasource.service';
import { AuthContext, CurrentAuth, NotInSample, Roles, TenantId } from '../../common/auth/auth-context';
import { Datasource } from '../../models/entities/datasource.entity';
import { WorkspaceRole } from '../../models/entities/workspace-member.entity';
import { CreateDatasourceDto, TestConnectionDto, UpdateDatasourceDto } from './dtos/datasource.dto';

/** Members ask questions of a datasource; owners and admins manage them. */
const CanManage = () => applyDecorators(Roles(WorkspaceRole.OWNER, WorkspaceRole.ADMIN), NotInSample());

/** The sample runs on our own server, whose address is nobody else's business. */
const withoutAddress = (d: Datasource) => ({ ...d, host: '', port: null, databaseName: null, username: null, lastError: null });

@ApiTags('Datasources')
@Controller('datasources')
export class DatasourceController {
  constructor(private readonly datasources: DatasourceService) {}

  @Get()
  @ApiOperation({ summary: 'List datasources' })
  async list(@CurrentAuth() auth: AuthContext) {
    const list = await this.datasources.list(auth.tenantId);
    return auth.sample ? list.map(withoutAddress) : list;
  }

  @CanManage()
  @Post()
  @ApiOperation({ summary: 'Add a MySQL or Elasticsearch datasource; it is tested as it is saved' })
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateDatasourceDto) {
    return this.datasources.create(auth, dto);
  }

  @CanManage()
  @Post('test')
  @ApiOperation({ summary: 'Test connection details without saving them' })
  testUnsaved(@TenantId() tenantId: number, @Body() dto: TestConnectionDto) {
    return this.datasources.testUnsaved(tenantId, dto);
  }

  @Get(':id')
  async get(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number) {
    const datasource = await this.datasources.get(auth.tenantId, id);
    return auth.sample ? withoutAddress(datasource) : datasource;
  }

  @CanManage()
  @Patch(':id')
  update(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDatasourceDto) {
    return this.datasources.update(auth, id, dto);
  }

  @CanManage()
  @Delete(':id')
  @ApiOperation({ summary: 'Delete a datasource and the charts pinned from it; its conversations stay' })
  remove(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number) {
    return this.datasources.remove(auth, id);
  }

  @CanManage()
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
