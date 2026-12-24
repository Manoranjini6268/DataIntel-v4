import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createConnection } from 'mysql2/promise';
import { DataSource } from 'typeorm';
import { RateLimiter } from '../common/auth/rate-limiter';
import type { MailContent } from '../features/mail/mail.templates';

export const ORIGIN = 'http://localhost:4200';
export const PASSWORD = 'correct horse battery';

/**
 * The whole API on a database of its own, reached over HTTP as a browser would. A spec
 * using it must mock the `@mastra/core` modules: they are ES modules Jest cannot load.
 */
export class ApiHarness {
  app: INestApplication;
  db: DataSource;
  base: string;
  readonly mails: { to: string; content: MailContent }[] = [];

  /** `database` is dropped before and after, so it must be a test one. */
  constructor(private readonly database: string) {
    if (!database.endsWith('_test')) throw new Error('The harness only uses databases named *_test');
  }

  async start(): Promise<void> {
    Object.assign(process.env, {
      DB_HOST: process.env.DB_HOST ?? '127.0.0.1', DB_USER: process.env.DB_USER ?? 'root', DB_PASSWORD: process.env.DB_PASSWORD ?? 'password',
      DB_NAME: this.database, AUTH_SECRET: 'x'.repeat(40), PASSWORD_ENCRYPTION_KEY: 'k'.repeat(32), CORS_ORIGIN: ORIGIN, APP_URL: ORIGIN,
      ENGINE_URL: 'http://127.0.0.1:1', CHAT_DAILY_LIMIT: '2', OPENAI_API_KEY: '', LANGFUSE_PUBLIC_KEY: '', SMTP_HOST: '',
    });
    await this.sql(`DROP DATABASE IF EXISTS ${this.database}`, `CREATE DATABASE ${this.database}`);
    const { AppModule } = await import('../app.module');
    const { MailService } = await import('../features/mail/mail.service');
    const send = async (to: string, content: MailContent) => void this.mails.push({ to, content });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ send, sendInBackground: send })
      .compile();
    this.app = module.createNestApplication({ logger: false });
    this.app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await this.app.listen(0, '127.0.0.1');
    this.base = (await this.app.getUrl()).replace(/\/$/, '');
    this.db = this.app.get(DataSource);
  }

  async stop(): Promise<void> {
    await this.app?.close();
    await this.sql(`DROP DATABASE IF EXISTS ${this.database}`);
  }

  clearLimits(): void {
    (this.app.get(RateLimiter) as unknown as { hits: Map<string, unknown> }).hits.clear();
  }

  browser(agent?: string): Browser {
    return new Browser(this, agent);
  }

  async lastMail(to: string, kind: string): Promise<MailContent> {
    for (let i = 0; i < 50; i++) {
      const found = this.mails.filter((m) => m.to === to && m.content.kind === kind).pop();
      if (found) return found.content;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`no ${kind} mail to ${to}`);
  }

  async codeFor(to: string, kind: string): Promise<string> {
    return /\b\d{6}\b/.exec((await this.lastMail(to, kind)).subject)![0];
  }

  async register(email: string, name = 'Asha', browser = this.browser()) {
    const started = await browser.post('/auth/register', { email, name, workspaceName: `${name} Inc`, password: PASSWORD });
    expect(started.status).toBe(202);
    const verified = await browser.post('/auth/verify', { challengeId: started.body.challengeId, code: await this.codeFor(email, 'verify-email') });
    expect(verified.status).toBe(200);
    return { browser, me: verified.body };
  }

  private async sql(...statements: string[]): Promise<void> {
    const root = await createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
    for (const statement of statements) await root.query(statement);
    await root.end();
  }
}

export class Browser {
  cookie = '';

  constructor(
    private readonly api: ApiHarness,
    readonly agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36',
  ) {}

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(this.api.base + path, {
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
