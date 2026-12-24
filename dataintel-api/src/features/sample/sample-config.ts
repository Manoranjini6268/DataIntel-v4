/** Where the sample shop's database is, and the read-only login its workspaces use. */
export interface SampleConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export const SAMPLE_TABLES = ['customers', 'products', 'orders', 'order_items'];

/** Null when this server offers no sample: it is set up with `npm run sample:setup`. */
export function sampleConfig(env: NodeJS.ProcessEnv = process.env): SampleConfig | null {
  if (!env.SAMPLE_DB_USER || !env.SAMPLE_DB_PASSWORD) return null;
  return {
    host: env.SAMPLE_DB_HOST || env.DB_HOST || 'localhost',
    port: Number(env.SAMPLE_DB_PORT || env.DB_PORT || 3306),
    database: env.SAMPLE_DB_NAME || 'dataintel_sample',
    user: env.SAMPLE_DB_USER,
    password: env.SAMPLE_DB_PASSWORD,
  };
}

/** What is wrong with a sample configuration, if anything. Its login is handed to every user's queries. */
export function sampleProblem(config: SampleConfig, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(config.database)) return 'SAMPLE_DB_NAME may only hold letters, digits and underscores';
  if (config.database.toLowerCase() === (env.DB_NAME || 'dataintel_v4').toLowerCase()) return 'SAMPLE_DB_NAME must not be the app database';
  if (!/^[A-Za-z0-9_]{1,32}$/.test(config.user)) return 'SAMPLE_DB_USER may only hold letters, digits and underscores';
  if (config.user.toLowerCase() === (env.DB_USER || 'root').toLowerCase()) return 'SAMPLE_DB_USER must be a login of its own, not the app database user';
  return null;
}
