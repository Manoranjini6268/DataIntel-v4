import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { CookieOptions, Request, Response } from 'express';
import { IsNull, MoreThan, Not, Repository } from 'typeorm';
import type { AuthContext } from '../../common/auth/auth-context';
import { hashToken, newSessionToken } from '../../common/auth/codes';
import { isProduction } from '../../common/config';
import { AuthSession } from '../../models/entities/auth-session.entity';
import { WorkspaceMember } from '../../models/entities/workspace-member.entity';

const SESSION_DAYS = 30;
const DAY_MS = 86_400_000;
/** last_seen_at is written at most this often, not on every request. */
const TOUCH_MS = 5 * 60_000;

/** `__Host-` makes the browser refuse the cookie unless it is Secure and tied to this exact host. */
const cookieName = (): string => (isProduction() ? '__Host-di_session' : 'di_session');
const cookieOptions = (): CookieOptions => ({ httpOnly: true, sameSite: 'lax', secure: isProduction(), path: '/' });

@Injectable()
export class SessionService {
  constructor(
    @InjectRepository(AuthSession) private readonly sessions: Repository<AuthSession>,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
  ) {}

  /** Signs this browser in. `newDevice` is true when the user has logged in before, but never from this browser. */
  async start(req: Request, res: Response, userId: number, tenantId: number): Promise<{ newDevice: boolean }> {
    const userAgent = (req.headers['user-agent'] ?? '').slice(0, 255);
    const known = await this.sessions.count({ where: { userId } });
    const sameBrowser = await this.sessions.count({ where: { userId, userAgent } });

    const token = newSessionToken();
    const now = new Date();
    await this.sessions.save(
      this.sessions.create({
        userId,
        tenantId,
        tokenHash: hashToken(token),
        userAgent,
        ip: req.ip ?? '',
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY_MS),
        revokedAt: null,
      }),
    );
    res.cookie(cookieName(), token, { ...cookieOptions(), maxAge: SESSION_DAYS * DAY_MS });
    return { newDevice: known > 0 && sameBrowser === 0 };
  }

  /** Who the request's cookie belongs to, or null. The role is read now, so losing it takes effect at once. */
  async resolve(req: Request): Promise<AuthContext | null> {
    const token = readCookie(req.headers.cookie, cookieName());
    if (!token) return null;
    const now = new Date();
    const session = await this.sessions.findOne({ where: { tokenHash: hashToken(token), revokedAt: IsNull(), expiresAt: MoreThan(now) } });
    if (!session) return null;
    const member = await this.members.findOne({ where: { userId: session.userId, tenantId: session.tenantId }, relations: { tenant: true } });
    if (!member) return null;
    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_MS) {
      await this.sessions.update({ id: session.id }, { lastSeenAt: now, ip: req.ip ?? '' });
    }
    return { sessionId: session.id, userId: session.userId, tenantId: session.tenantId, role: member.role, sample: member.tenant!.isSample };
  }

  /** The workspace the user last worked in, on any browser. */
  async lastTenant(userId: number): Promise<number | undefined> {
    return (await this.sessions.findOne({ where: { userId }, order: { lastSeenAt: 'DESC', id: 'DESC' } }))?.tenantId;
  }

  /** Points this browser at another workspace. The caller has checked the user is in it. */
  async moveTo(id: number, tenantId: number): Promise<void> {
    await this.sessions.update({ id }, { tenantId });
  }

  async list(userId: number, currentId: number) {
    const rows = await this.sessions.find({ where: { userId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) }, order: { lastSeenAt: 'DESC' } });
    return rows.map((s) => ({ id: s.id, device: describeDevice(s.userAgent), ip: s.ip, lastSeenAt: s.lastSeenAt, current: s.id === currentId }));
  }

  async revoke(userId: number, id: number): Promise<void> {
    await this.sessions.update({ id, userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  /** Signs the user out everywhere, or everywhere but `keepId`. */
  async revokeAll(userId: number, keepId?: number): Promise<void> {
    await this.sessions.update({ userId, revokedAt: IsNull(), ...(keepId ? { id: Not(keepId) } : {}) }, { revokedAt: new Date() });
  }

  clearCookie(res: Response): void {
    res.clearCookie(cookieName(), cookieOptions());
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/** "Chrome on Windows", for people to recognise. Never used to decide anything. */
export function describeDevice(userAgent: string): string {
  const find = (table: [RegExp, string][]) => table.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = find([[/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']]);
  const system = find([[/iPhone|iPad/, 'iOS'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X/, 'macOS'], [/Linux/, 'Linux']]);
  return browser && system ? `${browser} on ${system}` : (browser ?? system ?? 'Unknown browser');
}
