import { Body, Controller, Delete, Get, Param, ParseBoolPipe, ParseIntPipe, Patch, Post, Query, DefaultValuePipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DatasourceService } from './datasource.service';
import { AuthContext, CurrentAuth, Roles, TenantId } from '../../common/auth/auth-context';
import { WorkspaceRole } from '../../models/entities/workspace-member.entity';
import { CreateDatasourceDto, TestConnectionDto, UpdateDatasourceDto } from './dtos/datasource.dto';

/** Members ask questions of a datasource; owners and admins manage them. */
const CanManage = () => Roles(WorkspaceRole.OWNER, WorkspaceRole.ADMIN);

@ApiTags('Datasources')
@Controller('datasources')
export class DatasourceController {
  constructor(private readonly datasources: DatasourceService) {}

  @Get()
  @ApiOperation({ summary: 'List datasources' })
  list(@TenantId() tenantId: number) {
    return this.datasources.list(tenantId);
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
  get(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number) {
    return this.datasources.get(tenantId, id);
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
