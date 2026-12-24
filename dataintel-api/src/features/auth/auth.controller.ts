import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthContext, CurrentAuth, Public } from '../../common/auth/auth-context';
import { AuditService } from './audit.service';
import { AuthService } from './auth.service';
import { ChallengeDto, ChangePasswordDto, EmailDto, LoginDto, RegisterDto, ResetPasswordDto, UpdateProfileDto, VerifyCodeDto } from './dtos/auth.dto';
import { SessionService } from './session.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(202)
  @ApiOperation({ summary: 'Start a registration; the account exists once the emailed code is verified' })
  register(@Req() req: Request, @Body() dto: RegisterDto) {
    return this.auth.register(req, dto);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() dto: LoginDto) {
    return this.auth.login(req, res, dto.email, dto.password);
  }

  @Public()
  @Post('login-code')
  @HttpCode(202)
  @ApiOperation({ summary: 'Email a login code. Answers the same for an unknown address.' })
  loginCode(@Req() req: Request, @Body() dto: EmailDto) {
    return this.auth.requestLoginCode(req, dto.email);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(202)
  @ApiOperation({ summary: 'Email a password reset code. Answers the same for an unknown address.' })
  forgotPassword(@Req() req: Request, @Body() dto: EmailDto) {
    return this.auth.requestPasswordReset(req, dto.email);
  }

  @Public()
  @Post('resend')
  @HttpCode(202)
  resend(@Req() req: Request, @Body() dto: ChallengeDto) {
    return this.auth.resend(req, dto.challengeId);
  }

  @Public()
  @Post('verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Finish a registration or a code login, and sign in' })
  verify(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() dto: VerifyCodeDto) {
    return this.auth.verify(req, res, dto.challengeId, dto.code);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(200)
  @ApiOperation({ summary: 'Set a new password with an emailed code; signs out every other device' })
  resetPassword(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(req, res, dto.challengeId, dto.code, dto.password);
  }

  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.me(auth);
  }

  @Patch('me')
  updateMe(@CurrentAuth() auth: AuthContext, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(auth, dto.name);
  }

  @Post('change-password')
  @HttpCode(200)
  changePassword(@Req() req: Request, @CurrentAuth() auth: AuthContext, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(req, auth, dto.currentPassword, dto.password);
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentAuth() auth: AuthContext) {
    await this.sessions.revoke(auth.userId, auth.sessionId);
    this.sessions.clearCookie(res);
    await this.audit.record('logout', { ...auth, ip: req.ip });
    return { loggedOut: true };
  }

  @Get('sessions')
  listSessions(@CurrentAuth() auth: AuthContext) {
    return this.sessions.list(auth.userId, auth.sessionId);
  }

  @Delete('sessions')
  @ApiOperation({ summary: 'Sign out every other device' })
  async revokeOthers(@Req() req: Request, @CurrentAuth() auth: AuthContext) {
    await this.sessions.revokeAll(auth.userId, auth.sessionId);
    await this.audit.record('sessions.revoked', { ...auth, ip: req.ip });
    return { revoked: true };
  }

  @Delete('sessions/:id')
  async revokeSession(@Req() req: Request, @CurrentAuth() auth: AuthContext, @Param('id', ParseIntPipe) id: number) {
    await this.sessions.revoke(auth.userId, id);
    await this.audit.record('session.revoked', { ...auth, ip: req.ip });
    return { revoked: true };
  }
}
