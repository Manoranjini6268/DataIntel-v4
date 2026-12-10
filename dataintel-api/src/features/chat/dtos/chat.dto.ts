import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class ChatPromptDto {
  @ApiProperty({ description: 'The question for the Datasource Agent', example: 'What was revenue by month this year?' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message: string;

  @ApiPropertyOptional({ description: 'Continue this conversation; its datasource is used' })
  @IsOptional()
  @IsInt()
  conversationId?: number;

  @ApiPropertyOptional({ description: 'The datasource a NEW conversation asks about' })
  @IsOptional()
  @IsInt()
  @Min(1)
  datasourceId?: number;
}

export class RenameConversationDto {
  @ApiProperty({ maxLength: 255 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;
}
