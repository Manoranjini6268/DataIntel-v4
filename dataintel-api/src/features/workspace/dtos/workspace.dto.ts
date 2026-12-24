import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { WorkspaceRole } from '../../../models/entities/workspace-member.entity';
import { EmailDto, PASSWORD_MESSAGE } from '../../auth/dtos/auth.dto';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** A workspace has one owner, so nobody can be invited or promoted to it. */
const ASSIGNABLE = [WorkspaceRole.ADMIN, WorkspaceRole.MEMBER];

export class InviteDto extends EmailDto {
  @IsIn(ASSIGNABLE, { message: 'Choose Admin or Member.' })
  role: WorkspaceRole;
}

export class MemberRoleDto {
  @IsIn(ASSIGNABLE, { message: 'Choose Admin or Member.' })
  role: WorkspaceRole;
}

export class WorkspaceNameDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name your workspace.' })
  @MaxLength(120)
  name: string;
}

export class SwitchWorkspaceDto {
  @IsInt()
  workspaceId: number;
}

export class InviteTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  token: string;
}

export class JoinDto extends InviteTokenDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Enter your name.' })
  @MaxLength(120)
  name: string;

  @IsString()
  @MinLength(10, { message: PASSWORD_MESSAGE })
  @MaxLength(128, { message: PASSWORD_MESSAGE })
  password: string;
}
