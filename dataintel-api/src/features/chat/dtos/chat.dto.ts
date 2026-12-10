import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class ChatPromptDto {
  @ApiProperty({ description: 'The question', example: 'What was revenue by month this year?' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message: string;

  @ApiPropertyOptional({ description: 'Continue this conversation' })
  @IsOptional()
  @IsInt()
  conversationId?: number;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'The datasource this turn asks about: the Datasource Agent answers from it. null means General Chat (no queries). ' +
      "Left out, a continued conversation keeps the datasource it last used and a new one starts as General Chat.",
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  datasourceId?: number | null;
}

export class RenameConversationDto {
  @ApiProperty({ maxLength: 255 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;
}
