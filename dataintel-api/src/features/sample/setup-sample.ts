/**
 * Creates the sample shop's database, and a login that can read it and nothing else.
 * Safe to run again: it rebuilds the four sample tables. Run it with the app database's
 * settings in the environment or `.env`; that user must be able to create databases and users.
 *
 *   npm run sample:setup            (from source)
 *   node dist/features/sample/setup-sample.js   (from a build)
 */
import { existsSync } from 'node:fs';
import { createConnection, type Connection, type RowDataPacket } from 'mysql2/promise';
import { SAMPLE_TABLES, SampleConfig, sampleConfig, sampleProblem } from './sample-config';
import { buildShop } from './sample-shop';

const BATCH = 1000;
/** Written on every table this script makes. It only ever drops tables that carry it. */
const MARK = 'DataIntel sample';
const YESTERDAY = () => new Date(Date.now() - 86_400_000);

const TABLES = [
  `CREATE TABLE customers (id INT PRIMARY KEY, name VARCHAR(100) NOT NULL, email VARCHAR(150) NOT NULL, country VARCHAR(40) NOT NULL,
     segment ENUM('Home','Cafe','Office') NOT NULL, signed_up_at DATE NOT NULL)`,
  `CREATE TABLE products (id INT PRIMARY KEY, name VARCHAR(120) NOT NULL, category VARCHAR(40) NOT NULL, price DECIMAL(10,2) NOT NULL)`,
  `CREATE TABLE orders (id INT PRIMARY KEY, customer_id INT NOT NULL, status ENUM('Paid','Refunded','Cancelled') NOT NULL,
     channel ENUM('Web','Mobile app','Phone') NOT NULL, ordered_at DATETIME NOT NULL, total DECIMAL(12,2) NOT NULL, KEY ordered (ordered_at),
     FOREIGN KEY (customer_id) REFERENCES customers (id))`,
  `CREATE TABLE order_items (id INT PRIMARY KEY, order_id INT NOT NULL, product_id INT NOT NULL, quantity INT NOT NULL, unit_price DECIMAL(10,2) NOT NULL,
     FOREIGN KEY (order_id) REFERENCES orders (id), FOREIGN KEY (product_id) REFERENCES products (id))`,
];

/** Moves the shop's dates along, so "last month" always has orders in it. */
const KEEP_CURRENT = `CREATE EVENT keep_current ON SCHEDULE EVERY 1 HOUR DO
  BEGIN
    DECLARE behind INT;
    SELECT DATEDIFF(CURDATE(), DATE(MAX(ordered_at))) - 1 INTO behind FROM orders;
    IF behind > 0 THEN
      UPDATE orders SET ordered_at = ordered_at + INTERVAL behind DAY;
      UPDATE customers SET signed_up_at = signed_up_at + INTERVAL behind DAY;
    END IF;
  END`;

export async function setupSample(admin: { host: string; port: number; user: string; password: string }, config: SampleConfig): Promise<void> {
  const problem = sampleProblem(config);
  if (problem) throw new Error(problem);
  const db = await createConnection({ ...admin, charset: 'utf8mb4' });
  try {
    // Every check comes before the first change.
    await refuseOthersData(db, config.database);
    await refuseSharedLogin(db, config);
    await db.query(`CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4`);
    await db.query(`USE \`${config.database}\``);
    await db.query('DROP EVENT IF EXISTS keep_current');
    await db.query(`DROP TABLE IF EXISTS ${[...SAMPLE_TABLES].reverse().join(', ')}`);
    for (const statement of TABLES) await db.query(`${statement} COMMENT '${MARK}'`);
    const shop = buildShop(YESTERDAY());
    await insert(db, 'customers', shop.customers);
    await insert(db, 'products', shop.products);
    await insert(db, 'orders', shop.orders);
    await insert(db, 'order_items', shop.orderItems);
    await db.query(`ANALYZE TABLE ${SAMPLE_TABLES.join(', ')}`);
    await db.query(KEEP_CURRENT);
    await createReader(db, config);
  } finally {
    await db.end();
  }
}

/** The tables are dropped and rebuilt, so only ones made here may be in the database. A name proves nothing: any shop has "orders". */
async function refuseOthersData(db: Connection, database: string): Promise<void> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT TABLE_NAME AS name, TABLE_COMMENT AS comment FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?', [database]);
  const others = rows.filter((r) => r.comment !== MARK || !SAMPLE_TABLES.includes(String(r.name))).map((r) => String(r.name));
  if (others.length) throw new Error(`"${database}" holds tables this script did not make (${others.slice(0, 3).join(', ')}). Nothing was changed. Choose another SAMPLE_DB_NAME.`);
}

/** Everyone's sample queries run as this login, so it must not reach anything else. */
async function refuseSharedLogin(db: Connection, { user, database }: SampleConfig): Promise<void> {
  const [known] = await db.query<RowDataPacket[]>('SELECT 1 FROM mysql.user WHERE User = ? AND Host = ?', [user, '%']);
  if (!known.length) return;
  const [grants] = await db.query<RowDataPacket[]>('SHOW GRANTS FOR ?@?', [user, '%']);
  const extra = grants.map((row) => String(Object.values(row)[0])).filter((g) => !/^GRANT USAGE ON /.test(g) && !g.startsWith(`GRANT SELECT ON ${pattern(database)}.* TO`));
  if (extra.length) throw new Error(`The login "${user}" can do more than read the sample. Nothing was changed. Choose another SAMPLE_DB_USER. It has: ${extra[0]}`);
}

/** An underscore in a GRANT matches any character unless it is escaped. */
function pattern(database: string): string {
  return `\`${database.replace(/_/g, '\\_')}\``;
}

async function insert(db: Connection, table: string, rows: unknown[][]): Promise<void> {
  for (let i = 0; i < rows.length; i += BATCH) await db.query(`INSERT INTO ${table} VALUES ?`, [rows.slice(i, i + BATCH)]);
}

async function createReader(db: Connection, { user, password, database }: SampleConfig): Promise<void> {
  await db.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [user, '%', password]);
  await db.query('ALTER USER ?@? IDENTIFIED BY ?', [user, '%', password]);
  await db.query(`GRANT SELECT ON ${pattern(database)}.* TO ?@?`, [user, '%']);
}

async function main(): Promise<void> {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = sampleConfig();
  if (!config) throw new Error('Set SAMPLE_DB_USER and SAMPLE_DB_PASSWORD first. See .env.example.');
  await setupSample({ host: config.host, port: config.port, user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD ?? '' }, config);
  console.log(`The sample shop is ready in "${config.database}", read by the login "${config.user}".`);
}

if (require.main === module) {
  main().catch((err: Error) => {
    console.error(`The sample was not set up: ${err.message}`);
    process.exit(1);
  });
}
