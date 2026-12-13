import {
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";
import { ThrottlerGuard } from "@nestjs/throttler";

import { ratelimiterConfig } from "~/configs/ratelimiter.config.js";

/** Log the "rate limiter unavailable" warning at most once per interval. */
const WARN_INTERVAL_MS = 30_000;

/**
 * ThrottlerGuard that treats its Redis store as an optional dependency.
 *
 * - A genuine rate-limit decision (`ThrottlerException`, any HttpException)
 *   is always rethrown, so clients still get their 429.
 * - Anything else is a *storage* failure (Redis down, timeout). With
 *   `RATE_LIMIT_FAIL_OPEN=true` (default) the request is let through and a
 *   rate-limited warning is logged; with `false` the error propagates and
 *   the request fails with a 500.
 *
 * Health routes additionally opt out of throttling entirely with
 * `@SkipThrottle()`, so probes never depend on the store. See ADR-0007.
 */
@Injectable()
export class FailOpenThrottlerGuard extends ThrottlerGuard {
  private readonly warnLogger = new Logger(FailOpenThrottlerGuard.name);
  private lastWarnAt = 0;

  @Inject(ratelimiterConfig.KEY)
  private readonly ratelimiterConfigs: ConfigType<typeof ratelimiterConfig>;

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      return await super.canActivate(context);
    } catch (error) {
      if (error instanceof HttpException || !this.ratelimiterConfigs.failOpen) {
        throw error;
      }
      this.warnStorageFailure(error);
      return true;
    }
  }

  private warnStorageFailure(error: unknown): void {
    const now = Date.now();
    if (now - this.lastWarnAt < WARN_INTERVAL_MS) {
      return;
    }
    this.lastWarnAt = now;
    this.warnLogger.warn(
      `Rate-limit store unavailable; letting requests through (RATE_LIMIT_FAIL_OPEN=true): ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}
