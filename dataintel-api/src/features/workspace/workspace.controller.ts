import { applyDecorators, Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthContext, CurrentAuth, NotInSample, Public, Roles } from '../../common/auth/auth-context';
import { WorkspaceRole } from '../../models/entities/workspace-member.entity';
import { InviteDto, InviteTokenDto, JoinDto, MemberRoleDto, SwitchWorkspaceDto, WorkspaceNameDto } from './dtos/workspace.dto';
import { WorkspaceService } from './workspace.service';

const CanManage = () => applyDecorators(Roles(WorkspaceRole.OWNER, WorkspaceRole.ADMIN), NotInSample());

@ApiTags('Workspace')
@Controller('workspace')
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get('team')
  @ApiOperation({ summary: 'Members, and pending invitations for those who can manage them' })
  team(@CurrentAuth() auth: AuthContext) {
    return this.workspace.team(auth);
  }

  @CanManage()
  @Patch()
  rename(@CurrentAuth() auth: AuthContext, @Body() dto: WorkspaceNameDto) {
    return this.workspace.rename(auth, dto.name);
  }

  @Post('switch')
  @HttpCode(200)
  switch(@CurrentAuth() auth: AuthContext, @Body() dto: SwitchWorkspaceDto) {
    return this.workspace.switchTo(auth, dto.workspaceId);
  }

  @Post('leave')
  @HttpCode(200)
  leave(@CurrentAuth() auth: AuthContext) {
    return this.workspace.leave(auth);
  }

  @CanManage()
  @Patch('members/:userId')
  changeRole(@CurrentAuth() auth: AuthContext, @Param('userId', ParseIntPipe) userId: number, @Body() dto: MemberRoleDto) {
    return this.workspace.changeRole(auth, userId, dto.role);
  }

  @CanManage()
  @Delete('members/:userId')
  remove(@CurrentAuth() auth: AuthContext, @Param('userId', ParseIntPipe) userId: number) {
    return this.workspace.remove(auth, userId);
  }

  @CanManage()
  @Post('invites')
  @ApiOperation({ summary: 'Email an invitation. The link is never returned: it goes to the invited address only.' })
  invite(@CurrentAuth() auth: AuthContext, @Body() dto: InviteDto) {
    return this.workspace.invite(auth, dto);
  }

  @CanManage()
  @Post('invites/:id/resend')
  @HttpCode(200)
  resend(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number) {
    return this.workspace.resend(auth, id);
  }

  @CanManage()
  @Delete('invites/:id')
  withdraw(@CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number) {
    return this.workspace.withdraw(auth, id);
  }
}

/** The invited person's side. The token travels in the body, so it stays out of access logs. */
@ApiTags('Workspace')
@Controller('invites')
export class InviteController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Public()
  @Post('preview')
  @HttpCode(200)
  preview(@Req() req: Request, @Body() dto: InviteTokenDto) {
    return this.workspace.preview(req, dto.token);
  }

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Create an account from an invitation, join its workspace and sign in' })
  register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() dto: JoinDto) {
    return this.workspace.register(req, res, dto);
  }

  @Post('accept')
  @HttpCode(200)
  accept(@Req() req: Request, @CurrentAuth() auth: AuthContext, @Body() dto: InviteTokenDto) {
    return this.workspace.accept(req, auth, dto.token);
  }
}
