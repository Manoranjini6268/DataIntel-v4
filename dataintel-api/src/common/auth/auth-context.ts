import { createParamDecorator, ExecutionContext, SetMetadata, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { WorkspaceRole } from '../../models/entities/workspace-member.entity';

/** Who a request acts as, set by the SessionGuard from the session cookie and nowhere else. */
export interface AuthContext {
  sessionId: number;
  userId: number;
  tenantId: number;
  role: WorkspaceRole;
}

export interface AuthRequest extends Request {
  auth?: AuthContext;
}

export const IS_PUBLIC = 'auth:public';
export const ROLES = 'auth:roles';

/** Reachable without a session. Every other route needs one. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Only these workspace roles may call the route. */
export const Roles = (...roles: WorkspaceRole[]) => SetMetadata(ROLES, roles);

export function authOf(req: AuthRequest): AuthContext {
  // Reached only if a public route asks for a user: refuse rather than guess a tenant.
  if (!req.auth) throw new UnauthorizedException({ code: 'ERR_UNAUTHENTICATED', message: 'Log in to continue.' });
  return req.auth;
}

export const CurrentAuth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => authOf(ctx.switchToHttp().getRequest<AuthRequest>()));

/** The current request's tenant (workspace) id. */
export const TenantId = createParamDecorator((_data: unknown, ctx: ExecutionContext): number => authOf(ctx.switchToHttp().getRequest<AuthRequest>()).tenantId);
