import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { InjectRepository } from "@nestjs/typeorm";
import { IsNull, Repository } from "typeorm";

import type { AuthenticatedUser } from "~/common/types.js";
import { uuidv7 } from "~/common/utils/uuidv7.js";
import { authConfig } from "~/configs/auth.config.js";
import type { User } from "~/modules/users/entities/user.entity.js";
import { UsersService } from "~/modules/users/users.service.js";

import { authErrors } from "./auth-errors.js";
import { RefreshToken } from "./entities/refresh-token.entity.js";
import { sha256 } from "./token-hash.js";

const ALGORITHM = "HS256";

interface AccessClaims {
  sub: string;
  email: string;
  role: AuthenticatedUser["role"];
  typ: "access";
}

interface RefreshClaims {
  sub: string;
  /** Family id */
  fid: string;
  jti: string;
  typ: "refresh";
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  /** Access token lifetime in seconds. */
  expiresIn: number;
}

/**
 * Issues and validates JWT access tokens and database-backed refresh tokens.
 *
 * - Access tokens are short-lived and stateless: verified by signature only
 *   (so they cannot be revoked before they expire — keep JWT_ACCESS_TTL short).
 * - Refresh tokens are JWTs signed with a *different* secret whose sha256 is
 *   stored, rotated on every use, and revoked as a whole family when an
 *   already-used one is replayed.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    @Inject(authConfig.KEY)
    private readonly config: ConfigType<typeof authConfig>
  ) {}

  /** Starts a new refresh-token family (i.e. a new session) for a user. */
  issueForLogin(user: User): Promise<TokenPair> {
    return this.issue(user, uuidv7());
  }

  /** Verifies an access token and returns the identity it carries. */
  async verifyAccessToken(token: string): Promise<AuthenticatedUser> {
    let claims: AccessClaims;
    try {
      claims = await this.jwtService.verifyAsync<AccessClaims>(token, {
        secret: this.config.accessSecret,
        issuer: this.config.issuer,
        algorithms: [ALGORITHM],
      });
    } catch (error) {
      throw new UnauthorizedException(authErrors.invalidToken(), {
        cause: error,
      });
    }
    if (claims.typ !== "access") {
      throw new UnauthorizedException(authErrors.invalidToken());
    }
    return { id: claims.sub, email: claims.email, role: claims.role };
  }

  /**
   * Exchanges a refresh token for a new pair (rotation).
   *
   * Presenting a token that was already rotated is treated as theft or
   * replay: every token in its family is revoked and the call fails.
   */
  async rotate(refreshToken: string): Promise<{ pair: TokenPair; user: User }> {
    const claims = await this.verifyRefreshClaims(refreshToken);
    const stored = await this.refreshTokens.findOneBy({
      tokenHash: sha256(refreshToken),
    });
    if (!stored || stored.id !== claims.jti) {
      throw new UnauthorizedException(authErrors.invalidRefreshToken());
    }

    if (stored.revokedAt) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(authErrors.refreshTokenReused());
    }
    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(authErrors.invalidRefreshToken());
    }

    // A deleted (soft-deleted) user can no longer refresh.
    const user = await this.usersService.findById(stored.userId);
    if (!user) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(authErrors.invalidRefreshToken());
    }

    const newId = uuidv7();
    const pair = await this.refreshTokens.manager.transaction(
      async (manager) => {
        // Atomic compare-and-set: of two concurrent refreshes with the same
        // token, exactly one wins; the loser is treated as a replay.
        const result = await manager
          .createQueryBuilder()
          .update(RefreshToken)
          .set({ revokedAt: () => "now()", replacedById: newId })
          .where({ id: stored.id, revokedAt: IsNull() })
          .execute();
        if (!result.affected) {
          return null;
        }
        return this.issue(
          user,
          stored.familyId,
          newId,
          manager.getRepository(RefreshToken)
        );
      }
    );

    if (!pair) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(authErrors.refreshTokenReused());
    }
    return { pair, user };
  }

  /** Ends a session: revokes the token's whole family. Idempotent; never throws for bad tokens. */
  async revoke(refreshToken: string): Promise<void> {
    const stored = await this.refreshTokens.findOneBy({
      tokenHash: sha256(refreshToken),
    });
    if (stored) {
      await this.revokeFamily(stored.familyId);
    }
  }

  /** Ends every session of a user (password reset, account removal). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.refreshTokens.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() }
    );
  }

  private revokeFamily(familyId: string) {
    return this.refreshTokens.update(
      { familyId, revokedAt: IsNull() },
      { revokedAt: new Date() }
    );
  }

  private async verifyRefreshClaims(token: string): Promise<RefreshClaims> {
    let claims: RefreshClaims;
    try {
      claims = await this.jwtService.verifyAsync<RefreshClaims>(token, {
        secret: this.config.refreshSecret,
        issuer: this.config.issuer,
        algorithms: [ALGORITHM],
      });
    } catch (error) {
      throw new UnauthorizedException(authErrors.invalidRefreshToken(), {
        cause: error,
      });
    }
    if (claims.typ !== "refresh" || !claims.jti || !claims.fid) {
      throw new UnauthorizedException(authErrors.invalidRefreshToken());
    }
    return claims;
  }

  private async issue(
    user: User,
    familyId: string,
    tokenId: string = uuidv7(),
    repository: Repository<RefreshToken> = this.refreshTokens
  ): Promise<TokenPair> {
    const accessClaims: AccessClaims = {
      sub: user.id,
      email: user.email,
      role: user.role,
      typ: "access",
    };
    const refreshClaims: RefreshClaims = {
      sub: user.id,
      fid: familyId,
      jti: tokenId,
      typ: "refresh",
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessClaims, {
        secret: this.config.accessSecret,
        issuer: this.config.issuer,
        algorithm: ALGORITHM,
        expiresIn: this.config.accessTtl,
      }),
      this.jwtService.signAsync(refreshClaims, {
        secret: this.config.refreshSecret,
        issuer: this.config.issuer,
        algorithm: ALGORITHM,
        expiresIn: this.config.refreshTtl,
      }),
    ]);

    await repository.insert({
      id: tokenId,
      userId: user.id,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + this.config.refreshTtl * 1000),
      revokedAt: null,
      replacedById: null,
    });

    return {
      accessToken,
      refreshToken,
      tokenType: "Bearer",
      expiresIn: this.config.accessTtl,
    };
  }
}
