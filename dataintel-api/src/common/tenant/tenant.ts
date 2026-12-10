import { createParamDecorator, ExecutionContext, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** The tenant seeded by the first migration. Every request belongs to it until auth exists. */
export const DEFAULT_TENANT_ID = 1;

export interface TenantRequest extends Request {
  tenantId?: number;
}

/**
 * Resolves the tenant a request acts for — the ONE place that decides it.
 *
 * There is no login yet, so every request is the default tenant. When JWT auth is
 * added, this middleware is replaced by the auth guard setting `req.tenantId` from the
 * token's claims; nothing downstream changes, because every controller reads the tenant
 * through {@link TenantId} and every service filters by the id it is handed.
 */
@Injectable()
export class TenantMiddleware implements NestMiddleware {
  use(req: TenantRequest, _res: Response, next: NextFunction): void {
    req.tenantId = DEFAULT_TENANT_ID;
    next();
  }
}

/** The current request's tenant id. */
export const TenantId = createParamDecorator((_data: unknown, ctx: ExecutionContext): number => {
  const req = ctx.switchToHttp().getRequest<TenantRequest>();
  return req.tenantId ?? DEFAULT_TENANT_ID;
});
