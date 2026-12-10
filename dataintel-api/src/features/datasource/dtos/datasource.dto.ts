import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { DatasourceType } from '../../../models/entities/datasource.entity';

export class ConnectionDto {
  @ApiProperty({ enum: DatasourceType })
  @IsEnum(DatasourceType)
  type: DatasourceType;

  @ApiProperty({ description: 'MySQL host, or the Elasticsearch node URL', example: 'localhost' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  host: string;

  @ApiPropertyOptional({ example: 3306 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @ApiPropertyOptional({ description: 'MySQL database, or the Elasticsearch index pattern', example: 'shop' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  databaseName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  username?: string;

  @ApiPropertyOptional({ description: 'Write-only; stored encrypted and never returned' })
  @IsOptional()
  @IsString()
  password?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  useSsl?: boolean;
}

export class CreateDatasourceDto extends ConnectionDto {
  @ApiProperty({ example: 'Shop database' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;
}

export class UpdateDatasourceDto extends PartialType(CreateDatasourceDto) {}

/** Testing a saved datasource's edited form: its stored password is used when none is typed. */
export class TestConnectionDto extends ConnectionDto {
  @ApiPropertyOptional({ description: 'A saved datasource whose stored password to use' })
  @IsOptional()
  @IsInt()
  datasourceId?: number;
}
