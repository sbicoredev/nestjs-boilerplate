import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { uuidv7 } from "~/common/utils/uuidv7.js";

import {
  OneTimeToken,
  type OneTimeTokenType,
} from "./entities/one-time-token.entity.js";
import { generateOpaqueToken, sha256 } from "./token-hash.js";

@Injectable()
export class OneTimeTokenService {
  constructor(
    @InjectRepository(OneTimeToken)
    private readonly tokens: Repository<OneTimeToken>
  ) {}

  /**
   * Issues a new token and invalidates any earlier unused token of the same
   * type for that user (only the newest emailed link works).
   *
   * @returns the raw token — it exists nowhere else, so it must go straight
   *   into the email.
   */
  async issue(
    userId: string,
    type: OneTimeTokenType,
    ttlSeconds: number
  ): Promise<string> {
    const raw = generateOpaqueToken();
    await this.tokens.manager.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .update(OneTimeToken)
        .set({ usedAt: () => "now()" })
        .where('"userId" = :userId AND type = :type AND "usedAt" IS NULL', {
          userId,
          type,
        })
        .execute();
      await manager.getRepository(OneTimeToken).insert({
        id: uuidv7(),
        userId,
        type,
        tokenHash: sha256(raw),
        expiresAt: new Date(Date.now() + ttlSeconds * 1000),
        usedAt: null,
      });
    });
    return raw;
  }

  /**
   * Atomically marks a token used and returns its owner, or `null` if the
   * token is unknown, of another type, expired or already used. The single
   * conditional UPDATE makes double-spend impossible even under concurrency.
   */
  async consume(
    raw: string,
    type: OneTimeTokenType
  ): Promise<{ userId: string } | null> {
    const result = await this.tokens
      .createQueryBuilder()
      .update(OneTimeToken)
      .set({ usedAt: () => "now()" })
      .where(
        '"tokenHash" = :hash AND type = :type AND "usedAt" IS NULL AND "expiresAt" > now()',
        { hash: sha256(raw), type }
      )
      .returning(["userId"])
      .execute();

    const [row] = result.raw as Array<{ userId: string }>;
    return row ? { userId: row.userId } : null;
  }
}
