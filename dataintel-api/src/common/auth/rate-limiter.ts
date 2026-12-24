import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

const MAX_KEYS = 50_000;

/**
 * Sliding-window limits on sign-in and email requests. Held in memory, so they are per
 * API process; running more than one needs a shared store here.
 */
@Injectable()
export class RateLimiter {
  private readonly hits = new Map<string, { times: number[]; windowMs: number }>();

  /** Records one use of `key`, or refuses it with a 429 when `limit` was reached within the window. */
  consume(key: string, limit: number, windowMs: number): void {
    const now = Date.now();
    const times = (this.hits.get(key)?.times ?? []).filter((t) => now - t < windowMs);
    if (times.length >= limit) {
      const seconds = Math.ceil((times[0] + windowMs - now) / 1000);
      const wait = seconds > 90 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
      throw new HttpException({ code: 'ERR_TOO_MANY_REQUESTS', message: `Too many attempts. Try again in ${wait}.` }, HttpStatus.TOO_MANY_REQUESTS);
    }
    times.push(now);
    this.hits.delete(key); // re-inserted last, so the oldest keys are first
    this.hits.set(key, { times, windowMs });
    if (this.hits.size > MAX_KEYS) this.prune(now);
  }

  private prune(now: number): void {
    for (const [key, { times, windowMs }] of this.hits) if (now - times[times.length - 1] >= windowMs) this.hits.delete(key);
    for (const key of this.hits.keys()) {
      if (this.hits.size <= MAX_KEYS) break;
      this.hits.delete(key);
    }
  }
}
