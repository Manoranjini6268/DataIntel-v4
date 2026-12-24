import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { WorkspaceRole } from '../../models/entities/workspace-member.entity';
import { SessionService } from '../../features/auth/session.service';
import { allowedOrigins } from '../config';
import { AuthRequest, IS_PUBLIC, NOT_IN_SAMPLE, ROLES } from './auth-context';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Runs before every route: no session, no access, unless the route is marked @Public(). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    // The cookie is sent by the browser on its own, so a change must come from our own pages.
    const origin = req.headers.origin;
    if (!SAFE_METHODS.has(req.method) && origin && !allowedOrigins().includes(origin)) {
      throw new ForbiddenException({ code: 'ERR_ORIGIN', message: 'This request came from an unknown site.' });
    }

    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const auth = await this.sessions.resolve(req);
    if (!auth) throw new UnauthorizedException({ code: 'ERR_UNAUTHENTICATED', message: 'Log in to continue.' });
    req.auth = auth;

    const roles = this.reflector.getAllAndOverride<WorkspaceRole[]>(ROLES, targets);
    if (roles && !roles.includes(auth.role)) {
      throw new ForbiddenException({ code: 'ERR_FORBIDDEN', message: 'Only a workspace owner or admin can do this.' });
    }
    if (auth.sample && this.reflector.getAllAndOverride<boolean>(NOT_IN_SAMPLE, targets)) {
      throw new ForbiddenException({ code: 'ERR_SAMPLE', message: 'This is the sample workspace. Switch to your own to do this.' });
    }
    return true;
  }
}
