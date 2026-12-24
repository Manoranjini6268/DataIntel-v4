import { createConnection } from 'mysql2/promise';
import { setupSample } from './setup-sample';

jest.mock('mysql2/promise', () => ({ createConnection: jest.fn() }));

const ADMIN = { host: 'localhost', port: 3306, user: 'root', password: 'x' };
const CONFIG = { host: 'localhost', port: 3306, database: 'shop_sample', user: 'reader', password: 'x' };
const OWN_GRANT = 'GRANT SELECT ON `shop\\_sample`.* TO `reader`@`%`';

/** Runs the setup against a server holding these tables and grants; returns the statements that change something. */
async function changes(tables: { name: string; comment: string }[], grants: string[]) {
  const sent: string[] = [];
  const query = async (sql: string) => {
    sent.push(sql);
    if (sql.includes('information_schema.TABLES')) return [tables];
    if (sql.includes('mysql.user')) return [grants.length ? [{ 1: 1 }] : []];
    if (sql.startsWith('SHOW GRANTS')) return [grants.map((g) => ({ g }))];
    return [[]];
  };
  (createConnection as jest.Mock).mockResolvedValue({ query, end: async () => undefined });
  const error = await setupSample(ADMIN, CONFIG).then(() => null, (err: Error) => err.message);
  return { error, changed: sent.filter((sql) => !/^(SELECT|SHOW)/.test(sql)) };
}

describe('setupSample', () => {
  const mine = ['customers', 'products', 'orders', 'order_items'].map((name) => ({ name, comment: 'DataIntel sample' }));

  it("touches nothing in someone else's shop, even with the same table names", async () => {
    const { error, changed } = await changes(mine.map((t) => ({ ...t, comment: '' })), []);
    expect(error).toMatch(/did not make/);
    expect(changed).toEqual([]);
  });

  it('touches nothing when one table is not its own', async () => {
    const { error, changed } = await changes([...mine, { name: 'invoices', comment: '' }], []);
    expect(error).toMatch(/invoices/);
    expect(changed).toEqual([]);
  });

  it('touches nothing when the login can reach another database', async () => {
    const { error, changed } = await changes([], ['GRANT USAGE ON *.* TO `reader`@`%`', OWN_GRANT, 'GRANT SELECT ON `books`.* TO `reader`@`%`']);
    expect(error).toMatch(/more than read the sample/);
    expect(changed).toEqual([]);
  });

  it('makes the sample, and rebuilds the one it made', async () => {
    for (const [tables, grants] of [[[], []], [mine, ['GRANT USAGE ON *.* TO `reader`@`%`', OWN_GRANT]]] as [typeof mine, string[]][]) {
      const { error, changed } = await changes(tables, grants);
      expect(error).toBeNull();
      expect(changed.filter((sql) => /^CREATE TABLE .*COMMENT 'DataIntel sample'$/s.test(sql))).toHaveLength(4);
      expect(changed.at(-1)).toBe('GRANT SELECT ON `shop\\_sample`.* TO ?@?');
    }
  });
});
