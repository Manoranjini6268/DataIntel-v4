import { ApiHarness, Browser } from '../../testing/api-harness';
import { EngineClient } from '../engine/engine.client';
import { EngineError, type QueryResult } from '../engine/engine.types';

// The model library is ES modules, which Jest cannot load, and no test here asks a model anything.
jest.mock('@mastra/core/agent', () => ({ Agent: class {} }));
jest.mock('@mastra/core/tools', () => ({ createTool: (tool: unknown) => tool }));
jest.mock('@mastra/core/request-context', () => ({ RequestContext: class {} }));

/** Stands in for the engine: rows of the shape each of the story's queries returns. */
function rowsFor(sql: string): Record<string, unknown>[] {
  if (sql.includes('average_order')) return [{ revenue: 480_000.4, orders: 2400, average_order: 200 }];
  if (sql.includes('AS month')) return ['2026-10', '2026-11', '2026-12'].map((month, i) => ({ month, revenue: [40_000, 65_000, 30_000][i] }));
  if (sql.includes('p.category')) return [{ category: 'Espresso machines', revenue: 300 }, { category: 'Beans', revenue: 100 }];
  if (sql.includes('channel')) return [{ channel: 'Web', orders: 55 }, { channel: 'Mobile app', orders: 45 }];
  if (sql.includes('AS product')) return [{ product: 'Burr Grinder Mini', refund_rate: 15.2 }, { product: 'Hand Grinder', refund_rate: 5 }];
  return [{ refund_rate: 4.1 }];
}

function result(sql: string): QueryResult {
  const rows = rowsFor(sql);
  const columns = Object.entries(rows[0]).map(([name, value]) => ({ name, type: typeof value === 'number' ? ('number' as const) : ('string' as const) }));
  return { columns, rows, rowCount: rows.length, truncated: false, durationMs: 3, sql };
}

describe('the sample workspace', () => {
  const api = new ApiHarness('dataintel_v4_sample_test');
  let run: jest.SpyInstance;
  let person = 0;

  const workspaceOf = async (browser: Browser) => (await browser.get('/auth/me')).body;
  const open = (browser: Browser) => browser.post('/getting-started/sample');
  const newcomer = () => api.register(`person${++person}@example.com`);
  const samples = async () => Number((await api.db.query('SELECT COUNT(*) AS n FROM tenant WHERE is_sample = 1'))[0].n);

  beforeAll(async () => {
    Object.assign(process.env, { SAMPLE_DB_HOST: 'secret-host', SAMPLE_DB_NAME: 'shop_db', SAMPLE_DB_USER: 'reader', SAMPLE_DB_PASSWORD: 'reader-secret' });
    await api.start();
    const engine = api.app.get(EngineClient);
    run = jest.spyOn(engine, 'runQuery').mockImplementation(async (_ref, sql) => result(sql));
    jest.spyOn(engine, 'forget').mockResolvedValue({ forgotten: true });
  }, 60_000);
  beforeEach(() => api.clearLimits());
  afterAll(() => api.stop());

  it('opens with a finished chat and dashboard, apart from the real workspace', async () => {
    const { browser, me } = await newcomer();
    const opened = await open(browser);
    expect(opened.status).toBe(200);

    const now = await workspaceOf(browser);
    expect(now.workspace).toMatchObject({ name: 'Brightcup sample', sample: true });
    expect(now.workspaces).toHaveLength(2);

    const { messages } = (await browser.get(`/chat/conversations/${opened.body.conversationId}/messages`)).body;
    expect(messages).toHaveLength(8);
    expect(messages[1].content.message).toContain('**November 2026** was the best month, at $65,000');
    expect(messages[7].content.message).toContain('15% of the orders it is in were refunded, against 4%');
    expect(messages[7].toolCalls).toHaveLength(2);
    const [board] = (await browser.get('/dashboards')).body;
    expect(board).toMatchObject({ name: 'Shop overview', chartCount: 4 });

    await browser.post('/workspace/switch', { workspaceId: me.workspace.id });
    expect((await browser.get('/datasources')).body).toEqual([]);
    expect((await browser.get('/dashboards')).body).toEqual([]);
    expect((await browser.get('/chat/conversations')).body).toEqual([]);
  });

  it('is made once, even by two clicks at the same time', async () => {
    const { browser } = await newcomer();
    const before = await samples();
    const twice = await Promise.all([open(browser), open(browser)]);
    expect(twice.map((r) => r.status)).toEqual([200, 200]);
    await open(browser);
    expect(await samples()).toBe(before + 1);
  });

  it('gives away nothing about the server it runs on', async () => {
    const { browser } = await newcomer();
    await open(browser);
    const list = await browser.get('/datasources');
    const one = await browser.get(`/datasources/${list.body[0].id}`);
    for (const { body } of [list, one]) expect(JSON.stringify(body)).not.toMatch(/secret-host|shop_db|reader/);
  });

  it('cannot be changed, added to or shared', async () => {
    const { browser } = await newcomer();
    await open(browser);
    const [{ id }] = (await browser.get('/datasources')).body;
    const form = { name: 'Mine', type: 'MYSQL', host: 'localhost', databaseName: 'x' };
    for (const res of [
      await browser.post('/datasources', form),
      await browser.call('PATCH', `/datasources/${id}`, { name: 'x' }),
      await browser.call('DELETE', `/datasources/${id}`),
      await browser.post('/datasources/test', { type: 'MYSQL', host: 'localhost', databaseName: 'x', datasourceId: id }),
      await browser.post('/workspace/invites', { email: 'mate@example.com', role: 'MEMBER' }),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ERR_SAMPLE');
    }
  });

  it('goes back home and leaves nothing behind when deleted, on every browser', async () => {
    const { browser, me } = await newcomer();
    await open(browser);
    const sampleId = (await workspaceOf(browser)).workspace.id;
    const other = api.browser();
    expect((await other.post('/auth/login', { email: me.email, password: 'correct horse battery' })).body.workspace.id).toBe(sampleId);

    expect((await browser.call('DELETE', '/getting-started/sample')).status).toBe(200);
    for (const b of [browser, other]) expect((await workspaceOf(b)).workspace.id).toBe(me.workspace.id);
    for (const table of ['datasource', 'dashboard', 'chat_conversation', 'workspace_member']) {
      expect(Number((await api.db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE tenant_id = ?`, [sampleId]))[0].n)).toBe(0);
    }
    expect((await browser.call('DELETE', '/getting-started/sample')).status).toBe(404);
  });

  it('never deletes a real workspace', async () => {
    const { browser, me } = await newcomer();
    expect((await browser.call('DELETE', '/getting-started/sample')).status).toBe(404);
    expect((await workspaceOf(browser)).workspace.id).toBe(me.workspace.id);
  });

  it('leaves no half-made sample when the engine is down', async () => {
    const { browser, me } = await newcomer();
    const before = await samples();
    run.mockRejectedValueOnce(new EngineError({ phase: 'internal', code: 'ENGINE_UNREACHABLE', message: 'no' }));
    const res = await open(browser);
    expect(res.status).toBe(503);
    expect(await samples()).toBe(before);
    expect((await workspaceOf(browser)).workspace.id).toBe(me.workspace.id);
  });

  it('reports the steps done from what is in the workspace', async () => {
    const { browser } = await newcomer();
    const none = { connected: false, asked: false, pinned: false, invited: false };
    expect((await browser.get('/getting-started')).body).toEqual({ sampleAvailable: true, steps: none });
    await browser.post('/workspace/invites', { email: 'mate@example.com', role: 'MEMBER' });
    expect((await browser.get('/getting-started')).body.steps).toEqual({ ...none, invited: true });
    await open(browser);
    expect((await browser.get('/getting-started')).body.steps).toEqual({ connected: true, asked: true, pinned: true, invited: false });
  });
});
