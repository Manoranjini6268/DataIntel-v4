import { ApiHarness, PASSWORD } from '../../testing/api-harness';

// The model library is ES modules, which Jest cannot load, and no test here asks a model anything.
jest.mock('@mastra/core/agent', () => ({ Agent: class {} }));
jest.mock('@mastra/core/tools', () => ({ createTool: (tool: unknown) => tool }));
jest.mock('@mastra/core/request-context', () => ({ RequestContext: class {} }));

describe('accounts', () => {
  const api = new ApiHarness('dataintel_v4_accounts_test');
  const wrong = (code: string) => (code === '111111' ? '222222' : '111111');

  beforeAll(async () => {
    await api.start();
    // What an install from before accounts holds: a conversation nobody owns.
    await api.db.query("INSERT INTO chat_conversation (tenant_id, title) VALUES (1, 'Before accounts')");
  }, 60_000);

  beforeEach(() => api.clearLimits());
  afterAll(() => api.stop());

  it('refuses every private route without a session', async () => {
    const guest = api.browser();
    for (const path of ['/datasources', '/dashboards', '/chat/conversations', '/auth/me', '/auth/sessions', '/health/details']) {
      expect((await guest.get(path)).status).toBe(401);
    }
    expect((await guest.post('/chat', { message: 'hi' })).status).toBe(401);
    expect((await guest.get('/health')).body).toEqual({ status: 'ok', database: true });
  });

  it('gives the first account the existing workspace, and later ones their own', async () => {
    const first = await api.register('first@example.com', 'First');
    expect(first.me).toMatchObject({ role: 'OWNER', workspace: { id: 1, name: 'First Inc' } });
    expect((await first.browser.get('/chat/conversations')).body.map((c: { title: string }) => c.title)).toEqual(['Before accounts']);

    const second = await api.register('second@example.com', 'Second');
    expect(second.me.workspace.id).not.toBe(1);
    expect((await second.browser.get('/chat/conversations')).body).toEqual([]);
  });

  it('creates nothing until the email is verified', async () => {
    const res = await api.browser().post('/auth/register', { email: 'pending@example.com', name: 'P', workspaceName: 'P', password: PASSWORD });
    expect(res.status).toBe(202);
    expect(await api.db.query("SELECT id FROM app_user WHERE email = 'pending@example.com'")).toEqual([]);
    expect((await api.browser().post('/auth/login', { email: 'pending@example.com', password: PASSWORD })).status).toBe(401);
  });

  it('does not let someone else’s registration set the password', async () => {
    const [attacker, owner] = [api.browser(), api.browser()];
    const email = 'victim@example.com';
    const mine = await owner.post('/auth/register', { email, name: 'V', workspaceName: 'V', password: PASSWORD });
    const myCode = await api.codeFor(email, 'verify-email');
    await attacker.post('/auth/register', { email, name: 'A', workspaceName: 'A', password: 'attacker password' });
    const theirCode = await api.codeFor(email, 'verify-email');
    if (theirCode !== myCode) expect((await owner.post('/auth/verify', { challengeId: mine.body.challengeId, code: theirCode })).status).toBe(400);
    expect((await owner.post('/auth/verify', { challengeId: mine.body.challengeId, code: myCode })).status).toBe(200);
    expect((await attacker.post('/auth/login', { email, password: 'attacker password' })).status).toBe(401);
  });

  it('answers the same for known and unknown emails', async () => {
    await api.register('known@example.com');
    for (const path of ['/auth/login-code', '/auth/forgot-password']) {
      const known = await api.browser().post(path, { email: 'known@example.com' });
      const unknown = await api.browser().post(path, { email: 'nobody@example.com' });
      expect(unknown.status).toBe(known.status);
      expect(Object.keys(unknown.body)).toEqual(Object.keys(known.body));
    }
    expect(api.mails.some((m) => m.to === 'nobody@example.com')).toBe(false);
    const again = await api.browser().post('/auth/register', { email: 'known@example.com', name: 'K', workspaceName: 'K', password: PASSWORD });
    expect(again.status).toBe(202);
    await api.lastMail('known@example.com', 'already-registered');
  });

  it('logs in with a password, with a safe cookie', async () => {
    await api.register('pw@example.com');
    const browser = api.browser();
    expect((await browser.post('/auth/login', { email: 'pw@example.com', password: 'wrong password' })).status).toBe(401);
    const res = await browser.post('/auth/login', { email: ' PW@example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.setCookie).toMatch(/HttpOnly/);
    expect(res.setCookie).toMatch(/SameSite=Lax/);
    expect(JSON.stringify(res.body)).not.toMatch(/scrypt|password/i);
    const [{ n }] = await api.db.query('SELECT COUNT(*) n FROM auth_session WHERE token_hash = ?', [browser.cookie.split('=')[1]]);
    expect(Number(n)).toBe(0); // only the hash is stored
  });

  it('logs in with an emailed code, once', async () => {
    await api.register('otp@example.com');
    const browser = api.browser();
    const { body } = await browser.post('/auth/login-code', { email: 'otp@example.com' });
    const code = await api.codeFor('otp@example.com', 'login-code');
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code: wrong(code) })).status).toBe(400);
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code })).status).toBe(200);
    expect((await browser.get('/auth/me')).body.email).toBe('otp@example.com');
    expect((await api.browser().post('/auth/verify', { challengeId: body.challengeId, code })).status).toBe(400);
  });

  it('stops after five wrong codes, even sent at once', async () => {
    await api.register('guess@example.com');
    const browser = api.browser();
    const { body } = await browser.post('/auth/login-code', { email: 'guess@example.com' });
    const code = await api.codeFor('guess@example.com', 'login-code');
    await Promise.all(Array.from({ length: 8 }, () => browser.post('/auth/verify', { challengeId: body.challengeId, code: wrong(code) })));
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code })).body.code).toBe('ERR_CODE_EXPIRED');
  });

  it('lets one correct code sign in only one of several requests', async () => {
    await api.register('race@example.com');
    const { body } = await api.browser().post('/auth/login-code', { email: 'race@example.com' });
    const code = await api.codeFor('race@example.com', 'login-code');
    const results = await Promise.all(Array.from({ length: 4 }, () => api.browser().post('/auth/verify', { challengeId: body.challengeId, code })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('refuses an expired code, and a code used for another purpose', async () => {
    await api.register('expire@example.com');
    const browser = api.browser();
    const login = await browser.post('/auth/login-code', { email: 'expire@example.com' });
    const code = await api.codeFor('expire@example.com', 'login-code');
    expect((await browser.post('/auth/reset-password', { challengeId: login.body.challengeId, code, password: 'a new password' })).status).toBe(400);
    await api.db.query('UPDATE auth_challenge SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000), login.body.challengeId]);
    expect((await browser.post('/auth/verify', { challengeId: login.body.challengeId, code })).status).toBe(400);
  });

  it('resends a code after a pause, replacing the old one', async () => {
    await api.register('resend@example.com');
    const browser = api.browser();
    const { body } = await browser.post('/auth/login-code', { email: 'resend@example.com' });
    const old = await api.codeFor('resend@example.com', 'login-code');
    expect((await browser.post('/auth/resend', { challengeId: body.challengeId })).status).toBe(429);
    await api.db.query('UPDATE auth_challenge SET last_sent_at = ? WHERE id = ?', [new Date(Date.now() - 60_000), body.challengeId]);
    expect((await browser.post('/auth/resend', { challengeId: body.challengeId })).status).toBe(202);
    const fresh = await api.codeFor('resend@example.com', 'login-code');
    if (fresh !== old) expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code: old })).status).toBe(400);
    expect((await browser.post('/auth/verify', { challengeId: body.challengeId, code: fresh })).status).toBe(200);
  });

  it('resets a password and signs out every other device', async () => {
    const { browser: old } = await api.register('reset@example.com');
    const browser = api.browser();
    const { body } = await browser.post('/auth/forgot-password', { email: 'reset@example.com' });
    const code = await api.codeFor('reset@example.com', 'reset-password');
    expect((await browser.post('/auth/reset-password', { challengeId: body.challengeId, code, password: 'brand new password' })).status).toBe(200);
    expect((await old.get('/auth/me')).status).toBe(401);
    expect((await api.browser().post('/auth/login', { email: 'reset@example.com', password: PASSWORD })).status).toBe(401);
    expect((await api.browser().post('/auth/login', { email: 'reset@example.com', password: 'brand new password' })).status).toBe(200);
  });

  it('ends the session on logout, and alerts on a new browser only', async () => {
    const { browser } = await api.register('device@example.com');
    const cookie = browser.cookie;
    await browser.post('/auth/logout');
    browser.cookie = cookie;
    expect((await browser.get('/auth/me')).status).toBe(401);
    await browser.post('/auth/login', { email: 'device@example.com', password: PASSWORD });
    expect(api.mails.some((m) => m.to === 'device@example.com' && m.content.kind === 'new-device')).toBe(false);
    await api.browser('Mozilla/5.0 (Macintosh; Intel Mac OS X) Firefox/140.0').post('/auth/login', { email: 'device@example.com', password: PASSWORD });
    expect((await api.lastMail('device@example.com', 'new-device')).text).toContain('Firefox on macOS');
  });

  it('cannot end another user’s session', async () => {
    const a = await api.register('sess-a@example.com');
    const b = await api.register('sess-b@example.com');
    const [target] = (await a.browser.get('/auth/sessions')).body;
    await b.browser.call('DELETE', `/auth/sessions/${target.id}`);
    expect((await a.browser.get('/auth/me')).status).toBe(200);
  });

  it('refuses changes sent from another site', async () => {
    const { browser } = await api.register('csrf@example.com');
    expect((await browser.call('POST', '/dashboards', { name: 'x' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await browser.post('/dashboards', { name: 'x' })).status).toBe(201);
  });

  it('limits password guesses', async () => {
    const browser = api.browser();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await browser.post('/auth/login', { email: 'limit@example.com', password: 'nope' })).status);
    expect(statuses[9]).toBe(401);
    expect(statuses[10]).toBe(429);
  }, 20_000);

  it('keeps workspaces apart, chats private to a teammate, and datasources to admins', async () => {
    const owner = await api.register('owner@example.com', 'Owner');
    const outsider = await api.register('outsider@example.com', 'Outsider');
    const mate = await api.register('mate@example.com', 'Mate');
    const tenantId = owner.me.workspace.id;
    await api.db.query("INSERT INTO workspace_member (tenant_id, user_id, role, created_at) VALUES (?, ?, 'MEMBER', NOW())", [tenantId, mate.me.id]);
    await api.db.query('UPDATE auth_session SET tenant_id = ? WHERE user_id = ?', [tenantId, mate.me.id]);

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

    const { insertId } = await api.db.query("INSERT INTO chat_conversation (tenant_id, user_id, title) VALUES (?, ?, 'Private')", [tenantId, owner.me.id]);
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
    await api.db.query('DELETE FROM workspace_member WHERE tenant_id = ? AND user_id = ?', [tenantId, mate.me.id]);
    expect((await mate.browser.get('/datasources')).status).toBe(401);
  });

  it('stops chat at the daily limit', async () => {
    const { ChatUsageService } = await import('../chat/chat-usage.service');
    const { me } = await api.register('quota@example.com');
    const usage = api.app.get(ChatUsageService);
    const results = await Promise.allSettled([usage.take(me.id), usage.take(me.id), usage.take(me.id)]);
    expect(results.filter((r) => r.status === 'rejected').length).toBeGreaterThanOrEqual(1);
    await expect(usage.take(me.id)).rejects.toMatchObject({ status: 429 });
  });
});
