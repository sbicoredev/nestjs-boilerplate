import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";

import { appConfig } from "~/configs/app.config.js";
import { authConfig } from "~/configs/auth.config.js";
import { EmailQueue } from "~/core/email/email.queue.js";
import type { User } from "~/modules/users/entities/user.entity.js";
import { UsersService } from "~/modules/users/users.service.js";

import { authErrors } from "./auth-errors.js";
import type { LoginDto, RegisterDto } from "./dto/auth.dto.js";
import { OneTimeTokenService } from "./one-time-token.service.js";
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from "./password.js";
import { type TokenPair, TokenService } from "./token.service.js";

/** "3600" seconds -> "1 hour", "86400" -> "24 hours", "90" -> "2 minutes" */
export function formatDuration(seconds: number): string {
  if (seconds >= 3600) {
    const hours = Math.round(seconds / 3600);
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly tokenService: TokenService,
    private readonly oneTimeTokens: OneTimeTokenService,
    private readonly emailQueue: EmailQueue,
    @Inject(authConfig.KEY)
    private readonly config: ConfigType<typeof authConfig>,
    @Inject(appConfig.KEY)
    private readonly appConfigs: ConfigType<typeof appConfig>
  ) {}

  async register(dto: RegisterDto): Promise<User> {
    const user = await this.usersService.create({
      email: dto.email,
      name: dto.name,
      passwordHash: await hashPassword(dto.password),
    });
    await this.sendVerificationEmail(user);
    return user;
  }

  async login(dto: LoginDto): Promise<{ tokens: TokenPair; user: User }> {
    const user = await this.usersService.findByEmailWithPasswordHash(dto.email);
    if (!user) {
      // Spend the same CPU as a real check so timing doesn't reveal that
      // the account doesn't exist.
      await verifyAgainstDummy(dto.password);
      throw new UnauthorizedException(authErrors.invalidCredentials());
    }
    if (!(await verifyPassword(dto.password, user.passwordHash))) {
      throw new UnauthorizedException(authErrors.invalidCredentials());
    }
    if (needsRehash(user.passwordHash)) {
      await this.usersService.updatePasswordHash(
        user.id,
        await hashPassword(dto.password)
      );
    }

    return { tokens: await this.tokenService.issueForLogin(user), user };
  }

  refresh(refreshToken: string) {
    return this.tokenService.rotate(refreshToken);
  }

  logout(refreshToken: string): Promise<void> {
    return this.tokenService.revoke(refreshToken);
  }

  async me(userId: string): Promise<User> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      // Valid access token for a user deleted since it was issued.
      throw new UnauthorizedException(authErrors.invalidToken());
    }
    return user;
  }

  async verifyEmail(rawToken: string): Promise<void> {
    const consumed = await this.oneTimeTokens.consume(
      rawToken,
      "email_verification"
    );
    if (!consumed) {
      throw new BadRequestException(authErrors.invalidActionToken());
    }
    await this.usersService.markEmailVerified(consumed.userId);
  }

  async resendVerificationEmail(userId: string): Promise<void> {
    const user = await this.me(userId);
    if (user.emailVerifiedAt) {
      return;
    }
    await this.sendVerificationEmail(user);
  }

  /**
   * Answers the same way, and in about the same time, whether or not the
   * address has an account, so the endpoint can't be used to discover
   * registered emails.
   *
   * The lookup is the only work done before returning. Issuing the token
   * (a transaction) and queueing the email (Redis) happen afterwards and are
   * deliberately not awaited: awaiting them would make a known address visibly
   * slower than an unknown one. A failure there is logged, and the user simply
   * requests another link.
   */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      return;
    }
    this.sendPasswordResetEmail(user).catch((error: unknown) => {
      this.logger.error(
        `Password reset email for user ${user.id} failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined
      );
    });
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const consumed = await this.oneTimeTokens.consume(
      rawToken,
      "password_reset"
    );
    if (!consumed) {
      throw new BadRequestException(authErrors.invalidActionToken());
    }
    await this.usersService.updatePasswordHash(
      consumed.userId,
      await hashPassword(newPassword)
    );
    // Anyone holding a session from before the reset is signed out.
    await this.tokenService.revokeAllForUser(consumed.userId);
  }

  private async sendPasswordResetEmail(user: User): Promise<void> {
    const token = await this.oneTimeTokens.issue(
      user.id,
      "password_reset",
      this.config.passwordResetTtl
    );
    const queued = await this.emailQueue.enqueue({
      to: user.email,
      subject: `Reset your ${this.appConfigs.name} password`,
      template: "reset-password",
      context: {
        name: user.name,
        appName: this.appConfigs.name,
        actionUrl: `${this.config.frontendUrl}/reset-password?token=${token}`,
        expiresIn: formatDuration(this.config.passwordResetTtl),
      },
    });
    if (!queued) {
      this.logger.warn(
        `Password reset email for user ${user.id} was not queued; the user can request another`
      );
    }
  }

  private async sendVerificationEmail(user: User): Promise<void> {
    const token = await this.oneTimeTokens.issue(
      user.id,
      "email_verification",
      this.config.emailVerificationTtl
    );
    const queued = await this.emailQueue.enqueue({
      to: user.email,
      subject: `Verify your ${this.appConfigs.name} email`,
      template: "verify-email",
      context: {
        name: user.name,
        appName: this.appConfigs.name,
        actionUrl: `${this.config.frontendUrl}/verify-email?token=${token}`,
        expiresIn: formatDuration(this.config.emailVerificationTtl),
      },
    });
    if (!queued) {
      this.logger.warn(
        `Verification email for user ${user.id} was not queued; the user can request another`
      );
    }
  }
}
