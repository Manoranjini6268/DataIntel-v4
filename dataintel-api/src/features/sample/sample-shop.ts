/**
 * The sample shop: "Brightcup", a made-up seller of coffee equipment. The same data every
 * time, laid out back from a given day, with things in it worth finding: a holiday peak,
 * espresso machines earning most, and one grinder that started coming back.
 */
const DAY = 86_400_000;
const DAYS = 540;
const CUSTOMERS = 420;
const ORDERS = 4200;
/** The grinder with the fault, and how long ago the bad batch started shipping. */
const FAULTY = 'Burr Grinder Mini';
const FAULTY_SINCE_DAYS = 110;

const FIRST = ['Ava', 'Liam', 'Mia', 'Noah', 'Zoe', 'Arjun', 'Yuki', 'Lena', 'Omar', 'Ella', 'Hugo', 'Priya', 'Mateo', 'Ines', 'Tomas', 'Grace'];
const LAST = ['Smith', 'Müller', 'Martin', 'Patel', 'Brown', 'Sato', 'Garcia', 'Khan', 'Rossi', 'Lee', 'Novak', 'Silva', 'Jensen', 'Okafor'];
const COUNTRIES: [string, number][] = [['United States', 34], ['Germany', 19], ['United Kingdom', 16], ['India', 13], ['France', 10], ['Japan', 8]];
const SEGMENTS: [string, number][] = [['Home', 72], ['Cafe', 20], ['Office', 8]];
const CHANNELS: [string, number][] = [['Web', 55], ['Mobile app', 33], ['Phone', 12]];
/** Name, category, price, how often it is bought. */
const PRODUCTS: [string, string, number, number][] = [
  ['Duo Espresso Machine', 'Espresso machines', 649, 5], ['Compact Espresso Machine', 'Espresso machines', 329, 8], ['Pro Two-Group Machine', 'Espresso machines', 2490, 0.7],
  ['Burr Grinder Mini', 'Grinders', 89, 12], ['Burr Grinder Pro', 'Grinders', 249, 6], ['Hand Grinder', 'Grinders', 59, 8],
  ['Pour-Over Kettle', 'Brewers', 74, 11], ['Glass Dripper Set', 'Brewers', 38, 13], ['French Press', 'Brewers', 32, 12], ['Cold Brew Jug', 'Brewers', 29, 8],
  ['House Blend 1 kg', 'Beans', 24, 28], ['Single Origin Ethiopia 500 g', 'Beans', 18.5, 20], ['Decaf Blend 1 kg', 'Beans', 25, 9], ['Espresso Roast 1 kg', 'Beans', 26, 22],
  ['Paper Filters x200', 'Accessories', 9.5, 24], ['Milk Jug 350 ml', 'Accessories', 21, 10], ['Digital Scale', 'Accessories', 42, 9], ['Double-Wall Cups x2', 'Accessories', 27, 11],
];

export interface SampleShop {
  customers: unknown[][];
  products: unknown[][];
  orders: unknown[][];
  orderItems: unknown[][];
}

/** `lastDay` is the day of the newest orders. */
export function buildShop(lastDay: Date): SampleShop {
  const random = seeded(20_417);
  const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
  const weighted = <T>(list: [T, number][]): T => {
    let left = random() * list.reduce((sum, [, w]) => sum + w, 0);
    return (list.find(([, w]) => (left -= w) < 0) ?? list[list.length - 1])[0];
  };
  const end = Date.UTC(lastDay.getUTCFullYear(), lastDay.getUTCMonth(), lastDay.getUTCDate());
  const day = (daysAgo: number) => new Date(end - daysAgo * DAY);

  // Growth over the year and a half, with a peak in November and December.
  const demand: [number, number][] = Array.from({ length: DAYS }, (_, ago) => {
    const month = day(ago).getUTCMonth();
    return [ago, (1 + (DAYS - ago) / DAYS) * (month === 10 ? 1.45 : month === 11 ? 1.6 : month === 6 || month === 7 ? 0.85 : 1)];
  });

  const customers = Array.from({ length: CUSTOMERS }, (_, i) => {
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    return [i + 1, name, `customer${i + 1}@example.com`, weighted(COUNTRIES), weighted(SEGMENTS), iso(day(between(0, DAYS + 200))).slice(0, 10)];
  });
  const products = PRODUCTS.map(([name, category, price], i) => [i + 1, name, category, price]);
  const popularity = PRODUCTS.map(([, , , weight], i): [number, number] => [i, weight]);

  const placed = Array.from({ length: ORDERS }, () => weighted(demand)).sort((a, b) => b - a);
  const orders: unknown[][] = [];
  const orderItems: unknown[][] = [];
  placed.forEach((ago, i) => {
    const id = i + 1;
    const chosen = new Set(Array.from({ length: between(1, 3) }, () => weighted(popularity)));
    let total = 0;
    let faulty = false;
    for (const p of chosen) {
      const [name, , price] = PRODUCTS[p];
      const quantity = price > 200 ? 1 : between(1, 3);
      total += price * quantity;
      faulty ||= name === FAULTY && ago < FAULTY_SINCE_DAYS;
      orderItems.push([orderItems.length + 1, id, p + 1, quantity, price]);
    }
    const roll = random();
    const refunded = faulty ? 0.36 : 0.035;
    const status = roll < refunded ? 'Refunded' : roll > 0.97 ? 'Cancelled' : 'Paid';
    const at = new Date(day(ago).getTime() + between(7 * 60, 22 * 60) * 60_000);
    orders.push([id, between(1, CUSTOMERS), status, weighted(CHANNELS), iso(at), total.toFixed(2)]);
  });
  return { customers, products, orders, orderItems };
}

const iso = (date: Date) => date.toISOString().slice(0, 19).replace('T', ' ');

/** Small seeded generator (mulberry32), so everyone's sample tells the same story. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
