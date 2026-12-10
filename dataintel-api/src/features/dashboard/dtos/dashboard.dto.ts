import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class DashboardNameDto {
  @ApiProperty({ maxLength: 120, example: 'Sales overview' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;
}

export class PinChartDto {
  @ApiProperty({ description: 'The assistant message the chart is in' })
  @IsInt()
  @Min(1)
  messageId: number;

  @ApiProperty({ description: "The chart's index in that message's charts" })
  @IsInt()
  @Min(0)
  chartIndex: number;

  @ApiPropertyOptional({ description: 'A title other than the chart’s own', maxLength: 255 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  title?: string;
}

export class RenameChartDto {
  @ApiProperty({ maxLength: 255 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;
}

export class ReorderChartsDto {
  @ApiProperty({ type: [Number], description: 'Chart ids in their new order' })
  @IsArray()
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  chartIds: number[];
}

/** Grid bounds shared with the UI: 12 columns; rows are a fixed height each. */
export const GRID_COLUMNS = 12;
export const MIN_CHART_WIDTH = 3;
export const MIN_CHART_HEIGHT = 3;
export const MAX_CHART_HEIGHT = 16;

export class ChartLayoutItemDto {
  @ApiProperty()
  @IsInt()
  id: number;

  @ApiProperty({ minimum: MIN_CHART_WIDTH, maximum: GRID_COLUMNS })
  @IsInt()
  @Min(MIN_CHART_WIDTH)
  @Max(GRID_COLUMNS)
  width: number;

  @ApiProperty({ minimum: MIN_CHART_HEIGHT, maximum: MAX_CHART_HEIGHT })
  @IsInt()
  @Min(MIN_CHART_HEIGHT)
  @Max(MAX_CHART_HEIGHT)
  height: number;
}

export class SaveLayoutDto {
  @ApiProperty({ type: [ChartLayoutItemDto], description: 'Every chart of the board, in display order, with its size' })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ChartLayoutItemDto)
  charts: ChartLayoutItemDto[];
}
