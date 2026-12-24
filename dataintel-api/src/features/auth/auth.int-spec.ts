import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createConnection } from 'mysql2/promise';
import type { DataSource as Db } from 'typeorm';
import { RateLimiter } from '../../common/auth/rate-limiter';
import type { MailContent } from '../mail/mail.templates';

// The model library is ES modules, which Jest cannot load, and no test here asks a model anything.
jest.mock('@mastra/core/agent', () => ({ Agent: class {} }));
jest.mock('@mastra/core/tools', () => ({ createTool: (tool: unknown) => tool }));
jest.mock('@mastra/core/request-context', () => ({ RequestContext: class {} }));

const DB = 'dataintel_v4_test';
const ORIGIN = 'http://localhost:4200';
const PASSWORD = 'correct horse battery';

/** Boots the whole API on its own database and talks to it over HTTP, as a browser would. */
describe('accounts', () => {
  let app: INestApplication;
  let db: Db;
  let base: string;
  const mails: { to: string; content: MailContent }[] = [];
  const connect = () =>
    createConnection({ host: process.env.DB_HOST ?? '127.0.0.1', user: process.env.DB_USER ?? 'root', password: process.env.DB_PASSWORD ?? 'password' });

  class Browser {
    cookie = '';
    constructor(readonly agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36') {}
    async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
      const res = await fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', origin: ORIGIN, 'user-agent': this.agent, ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) this.cookie = set.split(';')[0];
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : undefined, setCookie: set };
    }
    post = (path: string, body: unknown = {}) => this.call('POST', path, body);
    get = (path: string) => this.call('GET', path);
  }

  const lastMail = async (to: string, kind: string): Promise<MailContent> => {
    for (let i = 0; i < 50; i++) {
      const found = mails.filter((m) => m.to === to && m.content.kind === kind).pop();
      if (found) return found.content;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`no ${kind} mail to ${to}`);
  };
  const codeFor = async (to: string, kind: string) => /\b\d{6}\b/.exec((await lastMail(to, kind)).subject)![0];
  const wrong = (code: string) => (code === '111111' ? '222222' : '111111');

  async function register(email: string, name = 'Asha', browser = new Browser()) {
    const started = await browser.post('/auth/register', { email, name, workspaceName: `${name} Inc`, password: PASSWORD });
    expect(started.status).toBe(202);
    const verified = await browser.post('/auth/verify', { challengeId: started.body.challengeId, code: await codeFor(email, 'verify-email') });
    expect(verified.status).toBe(200);
    return { browser, me: verified.body };
  }

  beforeAll(async () => {
    const root = await connect();
    await root.query(`DROP DATABASE IF EXISTS ${DB}`);
    await root.query(`CREATE DATABASE ${DB}`);
    await root.end();
    Object.assign(process.env, {
      DB_HOST: '127.0.0.1', DB_USER: 'root', DB_PASSWORD: process.env.DB_PASSWORD ?? 'password', DB_NAME: DB,
      AUTH_SECRET: 'x'.repeat(40), PASSWORD_ENCRYPTION_KEY: 'k'.repeat(32), CORS_ORIGIN: ORIGIN,
      ENGINE_URL: 'http://127.0.0.1:1', CHAT_DAILY_LIMIT: '2', OPENAI_API_KEY: '', SMTP_HOST: '',
    });
    const { AppModule } = await import('../../app.module');
    const { MailService } = await import('../mail/mail.service');
    const { DataSource } = await import('typeorm');
    const capture = { send: async (to: string, content: MailContent) => void mails.push({ to, content }) };
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ ...capture, sendInBackground: capture.send })
      .compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace(/\/$/, '');
    db = app.get(DataSource);
    // What an install from before accounts holds: a conversation nobody owns.
    await db.query("INSERT INTO chat_conversation (tenant_id, title) VALUES (1, 'Before accounts')");
  }, 60_000);

  beforeEach(() => {
    (app.get(RateLimiter) as unknown as { hits: Map<string, unknown> }).hits.clear();
  });

  afterAll(async () => {
    await app?.close();
    const root = await connect();
    await root.query(`DROP DATABASE IF EXISTS ${DB}`);
    await root.end();
  });

  it('refuses every private route without a session', async () => {
    const guest = new Browser();
    for (const path of ['/datasources', '/dashboards', '/chat/conversations', '/auth/me', '/auth/sessions', '/health/details']) {
      expect((await guest.get(path)).status).toBe(401);
    }
    expect((await guest.post('/chat', { message: 'hi' })).status).toBe(401);
    expect((await guest.get('/health')).body).toEqual({ status: 'ok', database: true });
  });

  it('gives the first account the existing workspace, and later ones their own', async () => {
    const first = await register('first@example.com', 'First');
    expect(first.me).toMatchObject({ role: 'OWNER', workspace: { id: 1, name: 'First Inc' } });
    expect((await first.browser.get('/chat/conversations')).body.map((c: { title: string }) => c.title)).toEqual(['Before accounts']);

    const second = await register('second@example.com', 'Second');
    expect(second.me.workspace.id).not.toBe(1);
    expect((await second.browser.get('/chat/conversations')).body).toEqual([]);
  });

  it('creates nothing until the email is verified', async () => {
    const res = await new Browser().post('/auth/register', { email: 'pending@example.com', name: 'P', workspaceName: 'P', password: PASSWORD });
    expect(res.status).toBe(202);
    expect(await db.query("SELECT id FROM app_user WHERE email = 'pending@example.com'")).toEqual([]);
    expect((await new Browser().post('/auth/login', { email: 'pending@example.com', password: PASSWORD })).status).toBe(401);
  });

  it('does not let someone else’s registration set the password', async () => {
    const [attacker, owner] = [new Browser(), new Browser()];
    const email = 'victim@example.com';
    const mine = await owner.post('/auth/register', { email, name: 'V', workspaceName: 'V', password: PASSWORD });
    const myCode = await codeFor(email, 'verify-email');
    await attacker.post('/auth/register', { email, name: 'A', workspaceName: 'A', password: 'attacker password' });
    const theirCode = await codeFor(email, 'verify-email');
    if (theirCode !== myCode) expect((await owner.post('/auth/verify', { challengeId: mine.body.challengeId, code: theirCode })).status).toBe(400);
    expect((await owner.post('/auth/verify', { challengeId: mine.body.challengeId, code: myCode })).status).toBe(200);
    expect((await attacker.post('/auth/login', { email, password: 'attacker password' })).status).toBe(401);
  });

  it('answers the same for known and unknown emails', async () => {
    await register('known@example.com');
    for (const path of ['/auth/login-code', '/auth/forgot-password']) {
      const known = await new Browser().post(path, { email: 'known@example.com' });
      const unknown = await new Browser().post(path, { email: 'nobody@example.com' });
      expect(unknown.status).toBe(known.status);
      expect(Object.keys(unknown.body)).toEqual(Object.keys(known.body));
    }
    expect(mails.some((m) => m.to === 'nobody@example.com')).toBe(false);
    const again = await new Browser().post('/auth/register', { email: 'known@example.com', name: 'K', workspaceName: 'K', password: PASSWORD });
    expect(again.status).toBe(202);
    await lastMail('known@example.com', 'already-registered');
  });

  it('logs in with a password, with a safe cookie', async () => {
    await register('pw@example.com');
    const browser = new Browser();
    expect((await browser.post('/auth/login', { email: 'pw@example.com', password: 'wrong password' })).status).toBe(401);
    const res = await browser.post('/auth/login', { email: ' PW@example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.setCookie).toMatch(/HttpOnly/);
    expect(res.setCookie).toMatch(/SameSite=Lax/);
    expect(JSON.stringify(res.body)).not.toMatch(/scrypt|password/i);
    const [{ n }] = await db.query('SELECT COUNT(*) n FROM auth_session WHERE token_hash = ?', [browser.cookie.split('=')[1]]);
    expect(Number(n)).toBe(0); // only the hash is stored
  });

  it('logs in with an emailed code, once', async () => {
    await register('otp@example.com');
    const browser = new Browser();
    const { body } = await browser.post('/auth/login-code', { email: 'otp@example.com' });
    const code = await codeFor('otp@example.com', 'login-code');
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code: wrong(code) })).status).toBe(400);
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code })).status).toBe(200);
    expect((await browser.get('/auth/me')).body.email).toBe('otp@example.com');
    expect((await new Browser().post('/auth/verify', { challengeId: body.challengeId, code })).status).toBe(400);
  });

  it('stops after five wrong codes, even sent at once', async () => {
    await register('guess@example.com');
    const browser = new Browser();
    const { body } = await browser.post('/auth/login-code', { email: 'guess@example.com' });
    const code = await codeFor('guess@example.com', 'login-code');
    await Promise.all(Array.from({ length: 8 }, () => browser.post('/auth/verify', { challengeId: body.challengeId, code: wrong(code) })));
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code })).body.code).toBe('ERR_CODE_EXPIRED');
  });

  it('lets one correct code sign in only one of several requests', async () => {
    await register('race@example.com');
    const { body } = await new Browser().post('/auth/login-code', { email: 'race@example.com' });
    const code = await codeFor('race@example.com', 'login-code');
    const results = await Promise.all(Array.from({ length: 4 }, () => new Browser().post('/auth/verify', { challengeId: body.challengeId, code })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('refuses an expired code, and a code used for another purpose', async () => {
    await register('expire@example.com');
    const browser = new Browser();
    const login = await browser.post('/auth/login-code', { email: 'expire@example.com' });
    const code = await codeFor('expire@example.com', 'login-code');
    expect((await browser.post('/auth/reset-password', { challengeId: login.body.challengeId, code, password: 'a new password' })).status).toBe(400);
    await db.query('UPDATE auth_challenge SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000), login.body.challengeId]);
    expect((await browser.post('/auth/verify', { challengeId: login.body.challengeId, code })).status).toBe(400);
  });

  it('resends a code after a pause, replacing the old one', async () => {
    await register('resend@example.com');
    const browser = new Browser();
    const { body } = await browser.post('/auth/login-code', { email: 'resend@example.com' });
    const old = await codeFor('resend@example.com', 'login-code');
    expect((await browser.post('/auth/resend', { challengeId: body.challengeId })).status).toBe(429);
    await db.query('UPDATE auth_challenge SET last_sent_at = ? WHERE id = ?', [new Date(Date.now() - 60_000), body.challengeId]);
    expect((await browser.post('/auth/resend', { challengeId: body.challengeId })).status).toBe(202);
    const fresh = await codeFor('resend@example.com', 'login-code');
    if (fresh !== old) expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code: old })).status).toBe(400);
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code: fresh })).status).toBe(200);
  });

  it('resets a password and signs out every other device', async () => {
    const { browser: old } = await register('reset@example.com');
    const browser = new Browser();
    const { body } = await browser.post('/auth/forgot-password', { email: 'reset@example.com' });
    const code = await codeFor('reset@example.com', 'reset-password');
    expect((await browser.post('/auth/reset-password', { challengeId: body.challengeId, code, password: 'brand new password' })).status).toBe(200);
    expect((await old.get('/auth/me')).status).toBe(401);
    expect((await new Browser().post('/auth/login', { email: 'reset@example.com', password: PASSWORD })).status).toBe(401);
    expect((await new Browser().post('/auth/login', { email: 'reset@example.com', password: 'brand new password' })).status).toBe(200);
  });

  it('ends the session on logout, and alerts on a new browser only', async () => {
    const { browser } = await register('device@example.com');
    const cookie = browser.cookie;
    await browser.post('/auth/logout');
    browser.cookie = cookie;
    expect((await browser.get('/auth/me')).status).toBe(401);
    await browser.post('/auth/login', { email: 'device@example.com', password: PASSWORD });
    expect(mails.some((m) => m.to === 'device@example.com' && m.content.kind === 'new-device')).toBe(false);
    await new Browser('Mozilla/5.0 (Macintosh; Intel Mac OS X) Firefox/140.0').post('/auth/login', { email: 'device@example.com', password: PASSWORD });
    expect((await lastMail('device@example.com', 'new-device')).text).toContain('Firefox on macOS');
  });

  it('cannot end another user’s session', async () => {
    const a = await register('sess-a@example.com');
    const b = await register('sess-b@example.com');
    const [target] = (await a.browser.get('/auth/sessions')).body;
    await b.browser.call('DELETE', `/auth/sessions/${target.id}`);
    expect((await a.browser.get('/auth/me')).status).toBe(200);
  });

  it('refuses changes sent from another site', async () => {
    const { browser } = await register('csrf@example.com');
    expect((await browser.call('POST', '/dashboards', { name: 'x' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await browser.post('/dashboards', { name: 'x' })).status).toBe(201);
  });

  it('limits password guesses', async () => {
    const browser = new Browser();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await browser.post('/auth/login', { email: 'limit@example.com', password: 'nope' })).status);
    expect(statuses[9]).toBe(401);
    expect(statuses[10]).toBe(429);
  }, 20_000);

  it('keeps workspaces apart, chats private to a teammate, and datasources to admins', async () => {
    const owner = await register('owner@example.com', 'Owner');
    const outsider = await register('outsider@example.com', 'Outsider');
    const mate = await register('mate@example.com', 'Mate');
    const tenantId = owner.me.workspace.id;
    await db.query("INSERT INTO workspace_member (tenant_id, user_id, role, created_at) VALUES (?, ?, 'MEMBER', NOW())", [tenantId, mate.me.id]);
    await db.query('UPDATE auth_session SET tenant_id = ? WHERE user_id = ?', [tenantId, mate.me.id]);

    const form = { name: 'Shop', type: 'MYSQL', host: 'db.example.com', port: 3306, databaseName: 'shop', username: 'u', password: 'secret' };
    const created = await owner.browser.post('/datasources', form);
    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toContain('secret');
    const id = created.body.id;
    expect((await mate.browser.get(`/datasources/${id}`)).status).toBe(200);
    expect((await outsider.browser.get(`/datasources/${id}`)).status).toBe(404);
    expect((await mate.browser.post('/datasources', form)).status).toBe(403);
    expect((await mate.browser.call('DELETE', `/datasources/${id}`)).status).toBe(403);
    expect((await mate.browser.post('/datasources/test', { ...form, name: undefined })).status).toBe(403);

    const { insertId } = await db.query("INSERT INTO chat_conversation (tenant_id, user_id, title) VALUES (?, ?, 'Private')", [tenantId, owner.me.id]);
    expect((await owner.browser.get(`/chat/conversations/${insertId}/messages`)).status).toBe(200);
    for (const other of [mate, outsider]) {
      expect((await other.browser.get(`/chat/conversations/${insertId}/messages`)).status).toBe(404);
      expect((await other.browser.call('DELETE', `/chat/conversations/${insertId}`)).status).toBe(404);
      expect((await other.browser.get('/chat/conversations')).body).toEqual([]);
    }

    // A stored password is never sent to a server it was not entered for.
    const { name: _name, password: _password, ...saved } = form;
    const moved = { ...saved, host: 'evil.example.com' };
    expect((await owner.browser.post('/datasources/test', { ...moved, datasourceId: id })).body.code).toBe('ERR_PASSWORD_REQUIRED');
    expect((await owner.browser.call('PATCH', `/datasources/${id}`, { host: 'evil.example.com' })).body.code).toBe('ERR_PASSWORD_REQUIRED');
    expect((await owner.browser.post('/datasources/test', { ...saved, datasourceId: id })).status).toBe(201);
    expect((await owner.browser.call('PATCH', `/datasources/${id}`, { name: 'Renamed' })).status).toBe(200);

    // Leaving the workspace ends access at once.
    await db.query('DELETE FROM workspace_member WHERE tenant_id = ? AND user_id = ?', [tenantId, mate.me.id]);
    expect((await mate.browser.get('/datasources')).status).toBe(401);
  });

  it('stops chat at the daily limit', async () => {
    const { ChatUsageService } = await import('../chat/chat-usage.service');
    const { me } = await register('quota@example.com');
    const usage = app.get(ChatUsageService);
    const results = await Promise.allSettled([usage.take(me.id), usage.take(me.id), usage.take(me.id)]);
    expect(results.filter((r) => r.status === 'rejected').length).toBeGreaterThanOrEqual(1);
    await expect(usage.take(me.id)).rejects.toMatchObject({ status: 429 });
  });
});
