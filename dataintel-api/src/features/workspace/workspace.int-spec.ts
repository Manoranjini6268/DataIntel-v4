import { ApiHarness, Browser, PASSWORD } from '../../testing/api-harness';

// The model library is ES modules, which Jest cannot load, and no test here asks a model anything.
jest.mock('@mastra/core/agent', () => ({ Agent: class {} }));
jest.mock('@mastra/core/tools', () => ({ createTool: (tool: unknown) => tool }));
jest.mock('@mastra/core/request-context', () => ({ RequestContext: class {} }));

describe('workspace invitations', () => {
  const api = new ApiHarness('dataintel_v4_invites_test');
  let owner: { browser: Browser; me: { id: number; workspace: { id: number } } };

  const tokenFor = async (email: string) => /#([\w-]+)/.exec((await api.lastMail(email, 'invite')).text)![1];
  const invite = (email: string, role = 'MEMBER', from = owner.browser) => from.post('/workspace/invites', { email, role });
  const team = async (browser = owner.browser) => (await browser.get('/workspace/team')).body;

  /** Invites someone new and has them join. */
  async function join(email: string, role = 'MEMBER') {
    expect((await invite(email, role)).status).toBe(201);
    const browser = api.browser();
    const res = await browser.post('/invites/register', { token: await tokenFor(email), name: 'Mate', password: PASSWORD });
    expect(res.status).toBe(201);
    return { browser, me: res.body };
  }

  beforeAll(async () => {
    await api.start();
    owner = await api.register('owner@example.com', 'Owner');
  }, 60_000);
  beforeEach(() => api.clearLimits());
  afterAll(() => api.stop());

  it('lets a new person join without a code, once', async () => {
    const res = await invite('new@example.com');
    const token = await tokenFor('new@example.com');
    expect(JSON.stringify(res.body)).not.toContain(token); // the inviter never sees the link
    expect(JSON.stringify(await team())).not.toContain(token);

    const guest = api.browser();
    expect((await guest.post('/invites/preview', { token })).body).toEqual({
      workspace: 'Owner Inc', invitedBy: 'Owner', email: 'new@example.com', role: 'MEMBER', hasAccount: false,
    });
    const joined = await guest.post('/invites/register', { token, name: 'New Person', password: PASSWORD });
    expect(joined.body).toMatchObject({ email: 'new@example.com', role: 'MEMBER', workspace: { id: owner.me.workspace.id } });
    expect((await api.browser().post('/invites/preview', { token })).status).toBe(404);
    expect((await api.browser().post('/auth/login', { email: 'new@example.com', password: PASSWORD })).status).toBe(200);
  });

  it('lets someone with an account join, and move between workspaces', async () => {
    const mate = await api.register('existing@example.com', 'Existing');
    await invite('existing@example.com', 'ADMIN');
    const token = await tokenFor('existing@example.com');
    expect((await api.browser().post('/invites/register', { token, name: 'X', password: PASSWORD })).status).toBe(409);
    expect((await api.browser().post('/invites/accept', { token })).status).toBe(401);

    const accepted = await mate.browser.post('/invites/accept', { token });
    expect(accepted.body).toMatchObject({ role: 'ADMIN', workspace: { name: 'Owner Inc' } });
    expect(accepted.body.workspaces).toHaveLength(2);

    const back = await mate.browser.post('/workspace/switch', { workspaceId: mate.me.workspace.id });
    expect(back.body).toMatchObject({ role: 'OWNER', workspace: { name: 'Existing Inc' } });
    expect((await team(mate.browser)).members).toHaveLength(1);
    // Logging in again returns to the workspace used last.
    expect((await api.browser().post('/auth/login', { email: 'existing@example.com', password: PASSWORD })).body.workspace.name).toBe('Existing Inc');
  });

  it('refuses an invitation meant for someone else, and keeps it usable', async () => {
    const thief = await api.register('thief@example.com', 'Thief');
    await invite('target@example.com');
    const token = await tokenFor('target@example.com');
    expect((await thief.browser.post('/invites/accept', { token })).body.code).toBe('ERR_INVITE_OTHER_EMAIL');
    expect((await api.browser().post('/invites/preview', { token })).status).toBe(200);
  });

  it('refuses withdrawn, expired and replaced links', async () => {
    const id = (await invite('stale@example.com')).body.id;
    const first = await tokenFor('stale@example.com');
    expect((await owner.browser.post(`/workspace/invites/${id}/resend`)).status).toBe(200);
    const second = await tokenFor('stale@example.com');
    const preview = async (token: string) => (await api.browser().post('/invites/preview', { token })).status;
    expect(await preview(first)).toBe(404);
    expect(await preview(second)).toBe(200);
    await api.db.query('UPDATE workspace_invite SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000), id]);
    expect(await preview(second)).toBe(404);
    expect((await api.browser().post('/invites/register', { token: second, name: 'X', password: PASSWORD })).status).toBe(404);

    const again = await invite('stale@example.com'); // an expired one can be replaced
    expect(again.status).toBe(201);
    await owner.browser.call('DELETE', `/workspace/invites/${again.body.id}`);
    expect(await preview(await tokenFor('stale@example.com'))).toBe(404);
  });

  it('joins only once when the link is used several times at once', async () => {
    await invite('race@example.com');
    const token = await tokenFor('race@example.com');
    const results = await Promise.all([1, 2, 3].map(() => api.browser().post('/invites/register', { token, name: 'Race', password: PASSWORD })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.some((r) => r.status >= 500)).toBe(false);
  });

  it('refuses duplicates and roles that cannot be given', async () => {
    expect((await invite('dup@example.com')).status).toBe(201);
    expect((await invite('DUP@example.com ')).body.code).toBe('ERR_ALREADY_INVITED');
    expect((await invite('owner@example.com')).body.code).toBe('ERR_ALREADY_MEMBER');
    expect((await invite('boss@example.com', 'OWNER')).status).toBe(400);
  });

  it('keeps management to owners and admins', async () => {
    const member = await join('member@example.com');
    const admin = await join('admin@example.com', 'ADMIN');
    const id = (await invite('pending@example.com')).body.id;

    expect((await team(member.browser)).invites).toEqual([]);
    for (const [method, path, body] of [
      ['POST', '/workspace/invites', { email: 'x@example.com', role: 'ADMIN' }], ['DELETE', `/workspace/invites/${id}`], ['POST', `/workspace/invites/${id}/resend`],
      ['PATCH', `/workspace/members/${member.me.id}`, { role: 'ADMIN' }], ['DELETE', `/workspace/members/${admin.me.id}`], ['PATCH', '/workspace', { name: 'Mine' }],
    ] as [string, string, unknown?][]) {
      expect((await member.browser.call(method, path, body)).status).toBe(403);
    }
    expect((await admin.browser.call('DELETE', `/workspace/members/${owner.me.id}`)).body.code).toBe('ERR_OWNER');
    expect((await admin.browser.call('PATCH', `/workspace/members/${owner.me.id}`, { role: 'MEMBER' })).status).toBe(403);
    expect((await admin.browser.call('PATCH', `/workspace/members/${admin.me.id}`, { role: 'MEMBER' })).body.code).toBe('ERR_SELF');
    expect((await owner.browser.post('/workspace/leave')).body.code).toBe('ERR_OWNER_LEAVE');
  });

  it('cannot reach another workspace’s members or invitations', async () => {
    const other = await api.register('other@example.com', 'Other');
    const id = (await invite('theirs@example.com')).body.id;
    expect((await other.browser.call('DELETE', `/workspace/invites/${id}`)).status).toBe(404);
    expect((await other.browser.post(`/workspace/invites/${id}/resend`)).status).toBe(404);
    expect((await other.browser.call('DELETE', `/workspace/members/${owner.me.id}`)).status).toBe(404);
    expect((await other.browser.post('/workspace/switch', { workspaceId: owner.me.workspace.id })).status).toBe(404);
  });

  it('ends access, and pending invitations, when someone is removed', async () => {
    const admin = await join('leaving@example.com', 'ADMIN');
    expect((await invite('friend@example.com', 'MEMBER', admin.browser)).status).toBe(201);
    expect((await owner.browser.call('DELETE', `/workspace/members/${admin.me.id}`)).status).toBe(200);
    expect((await admin.browser.get('/datasources')).status).toBe(401);
    expect((await api.browser().post('/invites/preview', { token: await tokenFor('friend@example.com') })).status).toBe(404);
    // They keep their account, with a workspace of their own.
    const back = await api.browser().post('/auth/login', { email: 'leaving@example.com', password: PASSWORD });
    expect(back.body).toMatchObject({ role: 'OWNER', workspace: { name: "Mate's workspace" } });
    expect(back.body.workspace.id).not.toBe(owner.me.workspace.id);
  });

  it('applies a role change at once', async () => {
    const mate = await join('promoted@example.com');
    expect((await owner.browser.call('PATCH', `/workspace/members/${mate.me.id}`, { role: 'ADMIN' })).status).toBe(200);
    expect((await invite('by-new-admin@example.com', 'MEMBER', mate.browser)).status).toBe(201);
    await owner.browser.call('PATCH', `/workspace/members/${mate.me.id}`, { role: 'MEMBER' });
    expect((await invite('later@example.com', 'MEMBER', mate.browser)).status).toBe(403);
    expect((await api.browser().post('/invites/preview', { token: await tokenFor('by-new-admin@example.com') })).status).toBe(404);
  });

  it('limits emails to one address', async () => {
    const id = (await invite('flood@example.com')).body.id;
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await owner.browser.post(`/workspace/invites/${id}/resend`)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 429]);
  });
});
