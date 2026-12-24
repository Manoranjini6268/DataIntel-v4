import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';

export const newCode = (): string => randomInt(0, 1_000_000).toString().padStart(6, '0');

/** Keyed with AUTH_SECRET: a plain hash of six digits could be reversed by trying them all. */
export const hashCode = (challengeId: string, code: string): string =>
  createHmac('sha256', process.env.AUTH_SECRET ?? '').update(`${challengeId}:${code}`).digest('hex');

export const sameHash = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const newSessionToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
