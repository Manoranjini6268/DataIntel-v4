import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { DataSource, IsNull, Repository } from 'typeorm';
import type { AuthContext } from '../../common/auth/auth-context';
import { hashPassword, verifyPassword } from '../../common/auth/password';
import { RateLimiter } from '../../common/auth/rate-limiter';
import { AuthChallenge, ChallengePurpose } from '../../models/entities/auth-challenge.entity';
import { ChatConversation } from '../../models/entities/chat-conversation.entity';
import { Tenant } from '../../models/entities/tenant.entity';
import { User } from '../../models/entities/user.entity';
import { WorkspaceMember, WorkspaceRole } from '../../models/entities/workspace-member.entity';
import { MailService } from '../mail/mail.service';
import { alreadyRegisteredMail, loginCodeMail, MailContent, newDeviceMail, passwordChangedMail, resetPasswordMail, verifyEmailMail, welcomeMail } from '../mail/mail.templates';
import { AuditService } from './audit.service';
import { ChallengeService, RESEND_AFTER_MS } from './challenge.service';
import { RegisterDto } from './dtos/auth.dto';
import { describeDevice, SessionService } from './session.service';

/** The workspace seeded before accounts existed. The first account to register takes it over. */
const DEFAULT_TENANT_ID = 1;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface ChallengeReply {
  challengeId: string;
  resendAfterSeconds: number;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
    private readonly challenges: ChallengeService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /** Emails a code. The reply is the same whether or not the address already has an account; only its owner learns that, by email. */
  async register(req: Request, dto: RegisterDto): Promise<ChallengeReply> {
    this.limitEmails(req, dto.email);
    const passwordHash = await hashPassword(dto.password);
    const existing = await this.users.findOneBy({ email: dto.email });
    const { id, code } = await this.challenges.create(
      ChallengePurpose.REGISTER,
      dto.email,
      existing?.id ?? null,
      existing ? null : { name: dto.name, workspaceName: dto.workspaceName, passwordHash },
    );
    await this.mail.send(dto.email, existing ? alreadyRegisteredMail() : verifyEmailMail(code));
    return reply(id);
  }

  async login(req: Request, res: Response, email: string, password: string) {
    this.limiter.consume(`login:ip:${req.ip}`, 50, 15 * MINUTE);
    this.limiter.consume(`login:${req.ip}:${email}`, 10, 15 * MINUTE);
    const user = await this.users.findOne({ where: { email }, select: { id: true, email: true, name: true, passwordHash: true } });
    if (!(await verifyPassword(password, user?.passwordHash)) || !user) {
      await this.audit.record('login.failed', { userId: user?.id, ip: req.ip });
      throw new UnauthorizedException({ code: 'ERR_BAD_CREDENTIALS', message: 'That email and password do not match.' });
    }
    return this.signIn(req, res, user, 'login.password');
  }

  requestLoginCode(req: Request, email: string): Promise<ChallengeReply> {
    return this.emailCode(req, email, ChallengePurpose.LOGIN);
  }

  requestPasswordReset(req: Request, email: string): Promise<ChallengeReply> {
    return this.emailCode(req, email, ChallengePurpose.RESET);
  }

  async resend(req: Request, challengeId: string): Promise<ChallengeReply> {
    this.limiter.consume(`mail:ip:${req.ip}`, 30, HOUR);
    const { challenge, code } = await this.challenges.renew(challengeId);
    if (challenge.purpose === ChallengePurpose.REGISTER) {
      this.mail.sendInBackground(challenge.email, challenge.userId ? alreadyRegisteredMail() : verifyEmailMail(code));
    } else if (challenge.userId) {
      this.mail.sendInBackground(challenge.email, codeMail(challenge.purpose, code));
    }
    return reply(challengeId);
  }

  /** Finishes a registration or an emailed-code login. */
  async verify(req: Request, res: Response, challengeId: string, code: string) {
    this.limiter.consume(`verify:ip:${req.ip}`, 60, 15 * MINUTE);
    const challenge = await this.challenges.consume(challengeId, code, [ChallengePurpose.REGISTER, ChallengePurpose.LOGIN]);
    if (challenge.purpose === ChallengePurpose.LOGIN) {
      return this.signIn(req, res, await this.userOf(challenge), 'login.code');
    }
    const user = await this.createAccount(challenge);
    this.mail.sendInBackground(user.email, welcomeMail(user.name));
    return this.signIn(req, res, user, 'account.created');
  }

  async resetPassword(req: Request, res: Response, challengeId: string, code: string, password: string) {
    this.limiter.consume(`verify:ip:${req.ip}`, 60, 15 * MINUTE);
    const user = await this.userOf(await this.challenges.consume(challengeId, code, [ChallengePurpose.RESET]));
    await this.users.update({ id: user.id }, { passwordHash: await hashPassword(password) });
    await this.sessions.revokeAll(user.id);
    this.mail.sendInBackground(user.email, passwordChangedMail());
    return this.signIn(req, res, user, 'password.reset');
  }

  async changePassword(req: Request, auth: AuthContext, currentPassword: string, password: string) {
    this.limiter.consume(`password:${auth.userId}`, 10, 15 * MINUTE);
    const user = await this.users.findOneOrFail({ where: { id: auth.userId }, select: { id: true, email: true, passwordHash: true } });
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new BadRequestException({ code: 'ERR_BAD_PASSWORD', message: 'Your current password is not right.' });
    }
    await this.users.update({ id: user.id }, { passwordHash: await hashPassword(password) });
    await this.sessions.revokeAll(user.id, auth.sessionId);
    await this.audit.record('password.changed', { ...auth, ip: req.ip });
    this.mail.sendInBackground(user.email, passwordChangedMail());
    return { changed: true };
  }

  async updateProfile(auth: AuthContext, name: string) {
    await this.users.update({ id: auth.userId }, { name });
    return this.me(auth);
  }

  async me(auth: Pick<AuthContext, 'userId' | 'tenantId'>) {
    const memberships = await this.members.find({ where: { userId: auth.userId }, relations: { user: true, tenant: true }, order: { id: 'ASC' } });
    const member = memberships.find((m) => m.tenantId === auth.tenantId);
    if (!member) throw new UnauthorizedException({ code: 'ERR_UNAUTHENTICATED', message: 'Log in to continue.' });
    return {
      id: member.userId,
      name: member.user!.name,
      email: member.user!.email,
      role: member.role,
      workspace: workspaceOf(member),
      workspaces: memberships.map(workspaceOf),
    };
  }

  private async emailCode(req: Request, email: string, purpose: ChallengePurpose.LOGIN | ChallengePurpose.RESET): Promise<ChallengeReply> {
    this.limitEmails(req, email);
    const user = await this.users.findOneBy({ email });
    const { id, code } = await this.challenges.create(purpose, email, user?.id ?? null);
    if (user) this.mail.sendInBackground(email, codeMail(purpose, code));
    return reply(id);
  }

  private limitEmails(req: Request, email: string): void {
    this.limiter.consume(`mail:ip:${req.ip}`, 30, HOUR);
    this.limiter.consume(`mail:to:${email}`, 6, HOUR);
  }

  private async userOf(challenge: AuthChallenge): Promise<User> {
    const user = challenge.userId ? await this.users.findOneBy({ id: challenge.userId }) : null;
    if (!user) throw new BadRequestException({ code: 'ERR_CODE_WRONG', message: 'That code is not right. Check the latest email and try again.' });
    return user;
  }

  /** The user and their workspace, from a confirmed registration. */
  private createAccount(challenge: AuthChallenge): Promise<User> {
    const details = challenge.registration;
    if (!details) throw alreadyRegistered();
    return this.db
      .transaction(async (manager) => {
        const now = new Date();
        const user = await manager.save(manager.create(User, { email: challenge.email, name: details.name, passwordHash: details.passwordHash, createdAt: now }));
        // Locked so two first registrations cannot both claim the default workspace.
        const seeded = await manager.findOne(Tenant, { where: { id: DEFAULT_TENANT_ID }, lock: { mode: 'pessimistic_write' } });
        const claimable = seeded && !(await manager.countBy(WorkspaceMember, { tenantId: DEFAULT_TENANT_ID }));
        let tenantId: number;
        if (claimable) {
          tenantId = DEFAULT_TENANT_ID;
          await manager.update(Tenant, { id: tenantId }, { name: details.workspaceName });
          await manager.update(ChatConversation, { tenantId, userId: IsNull() }, { userId: user.id, updatedAt: () => '`updated_at`' });
        } else {
          tenantId = (await manager.save(manager.create(Tenant, { name: details.workspaceName }))).id;
        }
        await manager.insert(WorkspaceMember, { tenantId, userId: user.id, role: WorkspaceRole.OWNER, createdAt: now });
        return user;
      })
      .catch((err: { code?: string }) => {
        if (err.code === 'ER_DUP_ENTRY') throw alreadyRegistered();
        throw err;
      });
  }

  /** For someone who joined by invitation and has since left: they keep their account, so they get a workspace of their own. */
  ownWorkspace(userId: number): Promise<WorkspaceMember> {
    return this.db.transaction(async (manager) => {
      const user = await manager.findOneByOrFail(User, { id: userId });
      const tenant = await manager.save(manager.create(Tenant, { name: `${user.name.split(/\s+/)[0]}'s workspace`.slice(0, 120) }));
      return manager.save(manager.create(WorkspaceMember, { tenantId: tenant.id, userId: user.id, role: WorkspaceRole.OWNER, createdAt: new Date() }));
    });
  }

  /** Starts a session in the workspace the user last used, or another of theirs. */
  async signIn(req: Request, res: Response, user: Pick<User, 'id' | 'email' | 'name'>, action: string) {
    const memberships = await this.members.find({ where: { userId: user.id }, order: { id: 'ASC' } });
    const last = await this.sessions.lastTenant(user.id);
    const member = memberships.find((m) => m.tenantId === last) ?? memberships[0] ?? (await this.ownWorkspace(user.id));
    const { newDevice } = await this.sessions.start(req, res, user.id, member.tenantId);
    await this.audit.record(action, { tenantId: member.tenantId, userId: user.id, ip: req.ip });
    if (newDevice) this.mail.sendInBackground(user.email, newDeviceMail(describeDevice(req.headers['user-agent'] ?? ''), req.ip ?? '', new Date()));
    return this.me({ userId: user.id, tenantId: member.tenantId });
  }
}

const workspaceOf = (m: WorkspaceMember) => ({ id: m.tenantId, name: m.tenant!.name, sample: m.tenant!.isSample });

const reply = (challengeId: string): ChallengeReply => ({ challengeId, resendAfterSeconds: RESEND_AFTER_MS / 1000 });

const codeMail = (purpose: ChallengePurpose, code: string): MailContent => (purpose === ChallengePurpose.RESET ? resetPasswordMail(code) : loginCodeMail(code));

const alreadyRegistered = () => new ConflictException({ code: 'ERR_ALREADY_REGISTERED', message: 'This email already has an account. Log in instead.' });
