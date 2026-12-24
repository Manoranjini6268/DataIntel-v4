import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { DataSource, EntityManager, MoreThan, Repository } from 'typeorm';
import type { AuthContext } from '../../common/auth/auth-context';
import { hashToken, newSessionToken } from '../../common/auth/codes';
import { hashPassword } from '../../common/auth/password';
import { RateLimiter } from '../../common/auth/rate-limiter';
import { Tenant } from '../../models/entities/tenant.entity';
import { User } from '../../models/entities/user.entity';
import { WorkspaceInvite } from '../../models/entities/workspace-invite.entity';
import { WorkspaceMember, WorkspaceRole } from '../../models/entities/workspace-member.entity';
import { AuditService } from '../auth/audit.service';
import { AuthService } from '../auth/auth.service';
import { SessionService } from '../auth/session.service';
import { MailService } from '../mail/mail.service';
import { inviteMail } from '../mail/mail.templates';
import { InviteDto, JoinDto } from './dtos/workspace.dto';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const INVITE_DAYS = 7;
const MAX_PENDING = 50;

const canManage = (role: WorkspaceRole): boolean => role !== WorkspaceRole.MEMBER;

/** Who is in a workspace, and how others join it. */
@Injectable()
export class WorkspaceService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
    @InjectRepository(WorkspaceInvite) private readonly invites: Repository<WorkspaceInvite>,
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  async team(auth: AuthContext) {
    const members = await this.members.find({ where: { tenantId: auth.tenantId }, relations: { user: true }, order: { id: 'ASC' } });
    const invites = canManage(auth.role)
      ? await this.invites.find({ where: { tenantId: auth.tenantId }, relations: { inviter: true }, order: { createdAt: 'DESC' } })
      : [];
    return {
      members: members.map((m) => ({ userId: m.userId, name: m.user!.name, email: m.user!.email, role: m.role, joinedAt: m.createdAt })),
      invites: invites.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        invitedBy: i.inviter!.name,
        expiresAt: i.expiresAt,
        expired: i.expiresAt.getTime() <= Date.now(),
      })),
    };
  }

  async rename(auth: AuthContext, name: string) {
    await this.tenants.update({ id: auth.tenantId }, { name });
    await this.audit.record('workspace.renamed', auth, name);
    return this.auth.me(auth);
  }

  async switchTo(auth: AuthContext, tenantId: number) {
    if (!(await this.members.findOneBy({ userId: auth.userId, tenantId }))) throw notFound('Workspace');
    await this.sessions.moveTo(auth.sessionId, tenantId);
    return this.auth.me({ userId: auth.userId, tenantId });
  }

  // -- inviting ------------------------------------------------------------- //

  async invite(auth: AuthContext, { email, role }: InviteDto) {
    const existing = await this.members.findOne({ where: { tenantId: auth.tenantId, user: { email } } });
    if (existing) throw new ConflictException({ code: 'ERR_ALREADY_MEMBER', message: `${email} is already in this workspace.` });
    if (await this.invites.findOneBy({ tenantId: auth.tenantId, email, expiresAt: MoreThan(new Date()) })) {
      throw new ConflictException({ code: 'ERR_ALREADY_INVITED', message: `${email} already has an invitation. Resend it from the list.` });
    }
    await this.invites.delete({ tenantId: auth.tenantId, email }); // an expired one
    if ((await this.invites.countBy({ tenantId: auth.tenantId })) >= MAX_PENDING) {
      throw new BadRequestException({ code: 'ERR_TOO_MANY_INVITES', message: `A workspace can have ${MAX_PENDING} pending invitations. Withdraw some first.` });
    }
    this.limit(auth, email);
    const token = newSessionToken();
    const invite = this.invites.create({ tenantId: auth.tenantId, email, role, tokenHash: hashToken(token), ...this.issuedBy(auth), createdAt: new Date() });
    await this.invites.save(invite).catch((err: { code?: string }) => {
      if (err.code === 'ER_DUP_ENTRY') throw new ConflictException({ code: 'ERR_ALREADY_INVITED', message: `${email} already has an invitation.` });
      throw err;
    });
    await this.audit.record('invite.sent', auth, `${email} as ${role}`);
    await this.email(auth, invite, token);
    return { id: invite.id };
  }

  /** Emails a fresh link; the previous one stops working. */
  async resend(auth: AuthContext, id: number) {
    const invite = await this.invites.findOneBy({ id, tenantId: auth.tenantId });
    if (!invite) throw notFound('Invitation');
    this.limit(auth, invite.email);
    const token = newSessionToken();
    await this.invites.update({ id }, { tokenHash: hashToken(token), ...this.issuedBy(auth) });
    await this.audit.record('invite.resent', auth, invite.email);
    await this.email(auth, invite, token);
    return { id };
  }

  async withdraw(auth: AuthContext, id: number) {
    const invite = await this.invites.findOneBy({ id, tenantId: auth.tenantId });
    if (!invite) throw notFound('Invitation');
    await this.invites.delete({ id });
    await this.audit.record('invite.withdrawn', auth, invite.email);
    return { withdrawn: true };
  }

  // -- joining -------------------------------------------------------------- //

  /** What the join page shows to whoever holds the link. */
  async preview(req: Request, token: string) {
    this.limiter.consume(`invite:ip:${req.ip}`, 60, HOUR);
    const invite = await this.usable(this.invites.manager, token);
    return {
      workspace: invite.tenant!.name,
      invitedBy: invite.inviter!.name,
      email: invite.email,
      role: invite.role,
      hasAccount: await this.users.existsBy({ email: invite.email }),
    };
  }

  /** Joins with the account that is signed in, which must be the one invited. */
  async accept(req: Request, auth: AuthContext, token: string) {
    const user = await this.users.findOneByOrFail({ id: auth.userId });
    const invite = await this.db.transaction(async (manager) => {
      const found = await this.usable(manager, token);
      if (found.email !== user.email) {
        throw new ForbiddenException({ code: 'ERR_INVITE_OTHER_EMAIL', message: `This invitation is for ${found.email}. Log in with that account to accept it.` });
      }
      await this.join(manager, found, user.id);
      return found;
    });
    await this.sessions.moveTo(auth.sessionId, invite.tenantId);
    await this.audit.record('invite.accepted', { tenantId: invite.tenantId, userId: user.id, ip: req.ip }, invite.email);
    return this.auth.me({ userId: user.id, tenantId: invite.tenantId });
  }

  /** Creates an account from an invitation. The link came by email, so no code is needed as well. */
  async register(req: Request, res: Response, dto: JoinDto) {
    this.limiter.consume(`invite:ip:${req.ip}`, 60, HOUR);
    await this.usable(this.invites.manager, dto.token); // before the costly hash
    const passwordHash = await hashPassword(dto.password);
    const { user, invite } = await this.db
      .transaction(async (manager) => {
        const found = await this.usable(manager, dto.token);
        const created = await manager.save(manager.create(User, { email: found.email, name: dto.name, passwordHash, createdAt: new Date() }));
        await this.join(manager, found, created.id);
        return { user: created, invite: found };
      })
      .catch((err: { code?: string }) => {
        if (err.code === 'ER_DUP_ENTRY') throw new ConflictException({ code: 'ERR_ALREADY_REGISTERED', message: 'This email already has an account. Log in to accept the invitation.' });
        throw err;
      });
    await this.audit.record('invite.accepted', { tenantId: invite.tenantId, userId: user.id, ip: req.ip }, invite.email);
    return this.auth.signIn(req, res, user, 'account.created');
  }

  private async usable(manager: EntityManager, token: string): Promise<WorkspaceInvite> {
    const invite = await manager.findOne(WorkspaceInvite, {
      where: { tokenHash: hashToken(token), expiresAt: MoreThan(new Date()) },
      relations: { tenant: true, inviter: true },
    });
    if (!invite) throw new NotFoundException({ code: 'ERR_INVITE_INVALID', message: 'This invitation has expired, was withdrawn or was already used. Ask for a new one.' });
    return invite;
  }

  /** Uses the invitation up and adds the member. Deleting the row is what makes it single-use: only one request can. */
  private async join(manager: EntityManager, invite: WorkspaceInvite, userId: number): Promise<void> {
    const { affected } = await manager.delete(WorkspaceInvite, { id: invite.id });
    if (!affected) throw notFound('Invitation');
    if (await manager.existsBy(WorkspaceMember, { tenantId: invite.tenantId, userId })) return;
    await manager.insert(WorkspaceMember, { tenantId: invite.tenantId, userId, role: invite.role, createdAt: new Date() });
  }

  // -- members -------------------------------------------------------------- //

  async changeRole(auth: AuthContext, userId: number, role: WorkspaceRole) {
    const member = await this.changeable(auth, userId);
    await this.members.update({ id: member.id }, { role });
    if (!canManage(role)) await this.dropInvitesOf(auth.tenantId, userId);
    await this.audit.record('member.role', auth, `${member.user!.email} to ${role}`);
    return { userId, role };
  }

  async remove(auth: AuthContext, userId: number) {
    const member = await this.changeable(auth, userId);
    await this.endMembership(member);
    await this.audit.record('member.removed', auth, member.user!.email);
    return { removed: true };
  }

  /** Leaves the workspace. The next request finds no membership, so the browser is asked to log in again. */
  async leave(auth: AuthContext) {
    if (auth.role === WorkspaceRole.OWNER) {
      throw new BadRequestException({ code: 'ERR_OWNER_LEAVE', message: 'The owner cannot leave the workspace.' });
    }
    await this.endMembership(await this.members.findOneByOrFail({ tenantId: auth.tenantId, userId: auth.userId }));
    await this.audit.record('member.left', auth);
    return { left: true };
  }

  private async changeable(auth: AuthContext, userId: number): Promise<WorkspaceMember> {
    const member = await this.members.findOne({ where: { tenantId: auth.tenantId, userId }, relations: { user: true } });
    if (!member) throw notFound('Member');
    if (member.role === WorkspaceRole.OWNER) throw new ForbiddenException({ code: 'ERR_OWNER', message: 'The workspace owner cannot be changed or removed.' });
    if (userId === auth.userId) throw new BadRequestException({ code: 'ERR_SELF', message: 'You cannot change your own role. Leave the workspace instead.' });
    return member;
  }

  private async endMembership(member: WorkspaceMember): Promise<void> {
    await this.members.delete({ id: member.id });
    await this.dropInvitesOf(member.tenantId, member.userId);
  }

  /** Invitations end with the authority of whoever sent them. */
  private async dropInvitesOf(tenantId: number, invitedBy: number): Promise<void> {
    await this.invites.delete({ tenantId, invitedBy });
  }

  // -- sending -------------------------------------------------------------- //

  /** Invitations go to strangers' inboxes, so one workspace or one address cannot be used to flood them. */
  private limit(auth: AuthContext, email: string): void {
    this.limiter.consume(`invite:user:${auth.userId}`, 30, DAY);
    this.limiter.consume(`invite:to:${email}`, 5, DAY);
  }

  private issuedBy(auth: AuthContext) {
    return { invitedBy: auth.userId, expiresAt: new Date(Date.now() + INVITE_DAYS * DAY) };
  }

  private async email(auth: AuthContext, invite: Pick<WorkspaceInvite, 'email' | 'role'>, token: string): Promise<void> {
    const { name, email, workspace } = await this.auth.me(auth);
    try {
      await this.mail.send(invite.email, inviteMail({ inviter: name, inviterEmail: email, workspace: workspace.name, role: invite.role, token, days: INVITE_DAYS }));
    } catch {
      throw new BadRequestException({ code: 'ERR_MAIL_FAILED', message: 'The invitation is saved, but its email could not be sent. Try Resend in a moment.' });
    }
  }
}

function notFound(what: string): NotFoundException {
  return new NotFoundException({ code: `ERR_NF_${what.toUpperCase()}`, message: `${what} not found.` });
}
