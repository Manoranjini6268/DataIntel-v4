import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';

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
