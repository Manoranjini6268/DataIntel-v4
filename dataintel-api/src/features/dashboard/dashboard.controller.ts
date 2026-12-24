import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthContext, CurrentAuth, TenantId } from '../../common/auth/auth-context';
import { DashboardService } from './dashboard.service';
import { DashboardNameDto, PinChartDto, RenameChartDto, ReorderChartsDto, SaveLayoutDto } from './dtos/dashboard.dto';

@ApiTags('Dashboards')
@Controller('dashboards')
export class DashboardController {
  constructor(private readonly dashboards: DashboardService) {}

  @Get()
  list(@TenantId() tenantId: number) {
    return this.dashboards.list(tenantId);
  }

  @Post()
  create(@TenantId() tenantId: number, @Body() body: DashboardNameDto) {
    return this.dashboards.create(tenantId, body.name);
  }

  @Post('default/charts')
  @ApiOperation({ summary: 'Pin a chart to the first dashboard, creating "My dashboard" when there is none' })
  pinToDefault(@CurrentAuth() auth: AuthContext, @Body() body: PinChartDto) {
    return this.dashboards.pin(auth, 'default', body.messageId, body.chartIndex, body.title);
  }

  @Get('pins/conversation/:conversationId')
  @ApiOperation({ summary: "Which of a conversation's charts are pinned, and to which dashboard" })
  pins(@CurrentAuth() auth: AuthContext, @Param('conversationId', ParseIntPipe) conversationId: number) {
    return this.dashboards.pinsForConversation(auth, conversationId);
  }

  @Get(':id')
  get(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number) {
    return this.dashboards.get(tenantId, id);
  }

  @Patch(':id')
  rename(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number, @Body() body: DashboardNameDto) {
    return this.dashboards.rename(tenantId, id, body.name);
  }

  @Delete(':id')
  remove(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number) {
    return this.dashboards.remove(tenantId, id);
  }

  @Post(':id/charts')
  @ApiOperation({ summary: 'Pin a chart from a chat answer; pinning the same chart twice returns the existing pin' })
  pin(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number, @Body() body: PinChartDto) {
    return this.dashboards.pin(auth, id, body.messageId, body.chartIndex, body.title);
  }

  @Post(':id/refresh')
  @ApiOperation({ summary: "Re-run every pinned chart's query and redraw it from the new rows" })
  refreshAll(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number) {
    return this.dashboards.refreshAll(tenantId, id);
  }

  @Put(':id/layout')
  @ApiOperation({ summary: "Save the board's grid layout: chart order plus each chart's width (of 12 columns) and height (rows)" })
  saveLayout(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number, @Body() body: SaveLayoutDto) {
    return this.dashboards.saveLayout(tenantId, id, body.charts);
  }

  @Post(':id/charts/order')
  reorder(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number, @Body() body: ReorderChartsDto) {
    return this.dashboards.reorder(tenantId, id, body.chartIds);
  }

  @Post(':id/charts/:chartId/refresh')
  refreshChart(
    @TenantId() tenantId: number,
    @Param('id', ParseIntPipe) id: number,
    @Param('chartId', ParseIntPipe) chartId: number,
  ) {
    return this.dashboards.refreshChart(tenantId, id, chartId);
  }

  @Patch(':id/charts/:chartId')
  renameChart(
    @TenantId() tenantId: number,
    @Param('id', ParseIntPipe) id: number,
    @Param('chartId', ParseIntPipe) chartId: number,
    @Body() body: RenameChartDto,
  ) {
    return this.dashboards.renameChart(tenantId, id, chartId, body.title);
  }

  @Delete(':id/charts/:chartId')
  unpin(@TenantId() tenantId: number, @Param('id', ParseIntPipe) id: number, @Param('chartId', ParseIntPipe) chartId: number) {
    return this.dashboards.unpin(tenantId, id, chartId);
  }
}
