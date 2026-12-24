import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { IsNull, LessThan, MoreThan, Repository } from 'typeorm';
import { hashCode, newCode, sameHash } from '../../common/auth/codes';
import { AuthChallenge, ChallengePurpose } from '../../models/entities/auth-challenge.entity';

const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 4;
export const RESEND_AFTER_MS = 45_000;
/** Expired requests are deleted after this, with the registration details they hold. */
const KEEP_MS = 86_400_000;

/** Issues and checks emailed codes: hashed, short-lived, single-use, and few guesses each. */
@Injectable()
export class ChallengeService {
  constructor(@InjectRepository(AuthChallenge) private readonly challenges: Repository<AuthChallenge>) {}

  async create(
    purpose: ChallengePurpose,
    email: string,
    userId: number | null,
    registration: AuthChallenge['registration'] = null,
  ): Promise<{ id: string; code: string }> {
    const now = new Date();
    await this.challenges.delete({ expiresAt: LessThan(new Date(now.getTime() - KEEP_MS)) });
    const id = randomUUID();
    const code = newCode();
    await this.challenges.insert({
      id,
      purpose,
      email,
      userId,
      registration: registration as never,
      codeHash: hashCode(id, code),
      attempts: 0,
      sends: 1,
      lastSentAt: now,
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      consumedAt: null,
    });
    return { id, code };
  }

  /** A new code for the same request; the old one stops working. Guesses already used stay used. */
  async renew(id: string): Promise<{ challenge: AuthChallenge; code: string }> {
    const now = new Date();
    const challenge = await this.challenges.findOne({ where: { id, consumedAt: IsNull() } });
    if (!challenge || challenge.attempts >= MAX_ATTEMPTS || challenge.sends >= MAX_SENDS) throw startAgain();
    const code = newCode();
    const { affected } = await this.challenges.update(
      { id, consumedAt: IsNull(), sends: challenge.sends, lastSentAt: LessThan(new Date(now.getTime() - RESEND_AFTER_MS)) },
      { codeHash: hashCode(id, code), sends: challenge.sends + 1, lastSentAt: now, expiresAt: new Date(now.getTime() + CODE_TTL_MS) },
    );
    if (!affected) {
      throw new HttpException({ code: 'ERR_RESEND_TOO_SOON', message: 'Wait a moment before asking for another code.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    return { challenge, code };
  }

  /**
   * Checks a code and uses it up. The guess is counted in the database before the code is
   * compared, and only one caller can consume it, so parallel requests gain nothing.
   */
  async consume(id: string, code: string, purposes: ChallengePurpose[]): Promise<AuthChallenge> {
    const now = new Date();
    const counted = await this.challenges
      .createQueryBuilder()
      .update()
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id AND consumed_at IS NULL AND expires_at > :now AND attempts < :max AND purpose IN (:...purposes)', { id, now, max: MAX_ATTEMPTS, purposes })
      .execute();
    if (!counted.affected) throw startAgain();

    const challenge = await this.challenges.findOneByOrFail({ id });
    if (!sameHash(challenge.codeHash, hashCode(id, code))) {
      if (challenge.attempts >= MAX_ATTEMPTS) throw startAgain();
      throw new BadRequestException({ code: 'ERR_CODE_WRONG', message: 'That code is not right. Check the latest email and try again.' });
    }
    const used = await this.challenges.update({ id, consumedAt: IsNull(), expiresAt: MoreThan(now) }, { consumedAt: now, registration: null as never });
    if (!used.affected) throw startAgain();
    return challenge;
  }
}

function startAgain(): BadRequestException {
  return new BadRequestException({ code: 'ERR_CODE_EXPIRED', message: 'This code has expired or was already used. Start again to get a new one.' });
}
