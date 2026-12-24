import { sampleConfig, sampleProblem } from './sample-config';
import { buildShop } from './sample-shop';

const LAST_DAY = new Date('2026-12-23T00:00:00Z');

describe('buildShop', () => {
  const shop = buildShop(LAST_DAY);
  const status = new Map(shop.orders.map((o) => [o[0], String(o[2])]));

  it('is the same shop every time', () => expect(buildShop(LAST_DAY)).toEqual(shop));

  it('ends on the last day, in order', () => {
    const dates = shop.orders.map((o) => String(o[4]).slice(0, 10));
    expect(dates[dates.length - 1]).toBe('2026-12-23');
    expect([...dates].sort()).toEqual(dates);
  });

  it('only refers to rows that exist', () => {
    const [customers, products] = [shop.customers, shop.products].map((rows) => new Set(rows.map((r) => r[0])));
    expect(shop.orders.every((o) => customers.has(o[1]))).toBe(true);
    expect(shop.orderItems.every((i) => status.has(i[1]) && products.has(i[2]))).toBe(true);
  });

  it('adds each order up from its lines', () => {
    const totals = new Map<unknown, number>();
    for (const [, order, , quantity, price] of shop.orderItems) totals.set(order, (totals.get(order) ?? 0) + Number(quantity) * Number(price));
    expect(shop.orders.every((o) => Math.abs(Number(o[5]) - totals.get(o[0])!) < 0.01)).toBe(true);
  });

  it('hides one product that comes back far more than the rest', () => {
    const rate = (product: unknown[]) => {
      const orders = shop.orderItems.filter((i) => i[2] === product[0]).map((i) => status.get(i[1]));
      return orders.filter((s) => s === 'Refunded').length / orders.length;
    };
    const [worst, next] = shop.products.map((p) => ({ name: p[1], rate: rate(p) })).sort((a, b) => b.rate - a.rate);
    expect(worst.name).toBe('Burr Grinder Mini');
    expect(worst.rate).toBeGreaterThan(next.rate * 1.5);
  });
});

describe('sample settings', () => {
  const env = { DB_NAME: 'app', DB_USER: 'root', SAMPLE_DB_USER: 'reader', SAMPLE_DB_PASSWORD: 'x' };
  const problem = (more: Record<string, string>) => sampleProblem(sampleConfig({ ...env, ...more })!, { ...env, ...more });

  it('offers no sample until a login is set', () => expect(sampleConfig({ SAMPLE_DB_USER: 'reader' })).toBeNull());
  it('accepts a database and login of its own', () => expect(problem({})).toBeNull());
  it('refuses the app database', () => expect(problem({ SAMPLE_DB_NAME: 'APP' })).toMatch(/app database/));
  it('refuses the app login', () => expect(problem({ SAMPLE_DB_USER: 'root' })).toMatch(/login of its own/));
  it('refuses names that would need quoting', () => expect(problem({ SAMPLE_DB_NAME: 'a`b' })).toMatch(/letters/));
});
