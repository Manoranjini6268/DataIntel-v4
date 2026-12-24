/** Settings that accounts and email read, in one place. */
export const isProduction = (): boolean => process.env.NODE_ENV === 'production';
export const brandName = (): string => process.env.BRAND_NAME || 'DataIntel';
export const appUrl = (): string => (process.env.APP_URL || 'http://localhost:4200').replace(/\/$/, '');
export const allowedOrigins = (): string[] =>
  (process.env.CORS_ORIGIN || 'http://localhost:4200').split(',').map((o) => o.trim().replace(/\/$/, ''));

/** Refuses to start on a configuration that would be unsafe or could not send email. */
export function assertConfig(): void {
  const problems: string[] = [];
  if ((process.env.AUTH_SECRET ?? '').length < 32) problems.push('AUTH_SECRET must be at least 32 characters');
  if (isProduction()) {
    if (!process.env.SMTP_HOST) problems.push('SMTP_HOST is required in production');
    if (!process.env.MAIL_FROM) problems.push('MAIL_FROM is required in production');
    if (!process.env.ENGINE_API_KEY) problems.push('ENGINE_API_KEY is required in production');
    if (!appUrl().startsWith('https://')) problems.push('APP_URL must be https in production');
  }
  if (problems.length) throw new Error(`Invalid configuration: ${problems.join('; ')}. See .env.example.`);
}
