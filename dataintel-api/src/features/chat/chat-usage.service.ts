import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/** How many questions each user asks a day. Every one costs model tokens, so there is a limit. */
@Injectable()
export class ChatUsageService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** Counts one question, or refuses it when the day's are used up. */
  async take(userId: number): Promise<void> {
    const limit = Number(process.env.CHAT_DAILY_LIMIT ?? 100);
    const day = new Date().toISOString().slice(0, 10);
    // Counted first and read after, so questions sent at once cannot all slip under the limit.
    await this.db.query('INSERT INTO chat_usage (user_id, day, turns) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE turns = turns + 1', [userId, day]);
    const [{ turns }] = await this.db.query('SELECT turns FROM chat_usage WHERE user_id = ? AND day = ?', [userId, day]);
    if (Number(turns) > limit) {
      throw new HttpException(
        { code: 'ERR_DAILY_LIMIT', message: `You have used today's ${limit} questions. The count resets at midnight UTC.` },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
