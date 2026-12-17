import type { NextFunction, Request, Response } from "express";

import type { AppConfig } from "~/configs/app.config.js";
import type { AuthConfig } from "~/configs/auth.config.js";
import type { CacheConfig } from "~/configs/cache.config.js";
import type { DatabaseConfig } from "~/configs/database.config.js";
import type { EmailConfig } from "~/configs/email.config.js";
import type { ObservabilityConfig } from "~/configs/observability.config.js";
import type { QueueConfig } from "~/configs/queue.config.js";
import type { RatelimiterConfig } from "~/configs/ratelimiter.config.js";
import type { RedisConfig } from "~/configs/redis.config.js";

import {
  APP_CONFIG_TOKEN,
  AUTH_CONFIG_TOKEN,
  CACHE_CONFIG_TOKEN,
  DB_CONFIG_TOKEN,
  EMAIL_CONFIG_TOKEN,
  OBSERVABILITY_CONFIG_TOKEN,
  QUEUE_CONFIG_TOKEN,
  RATELIMITER_CONFIG_TOKEN,
  REDIS_CONFIG_TOKEN,
} from "./constants/config.js";
import type { UserRoleName } from "./decorators/roles.decorator.js";

export type Configurations = {
  [APP_CONFIG_TOKEN]: AppConfig;
  [DB_CONFIG_TOKEN]: DatabaseConfig;
  [REDIS_CONFIG_TOKEN]: RedisConfig;
  [CACHE_CONFIG_TOKEN]: CacheConfig;
  [RATELIMITER_CONFIG_TOKEN]: RatelimiterConfig;
  [EMAIL_CONFIG_TOKEN]: EmailConfig;
  [AUTH_CONFIG_TOKEN]: AuthConfig;
  [QUEUE_CONFIG_TOKEN]: QueueConfig;
  [OBSERVABILITY_CONFIG_TOKEN]: ObservabilityConfig;
};

/** The identity JwtAuthGuard attaches to `request.user` (from the access-token claims). */
export type AuthenticatedUser = {
  id: string;
  email: string;
  role: UserRoleName;
};

export type NestRequest = Request & { id: string; user?: AuthenticatedUser };
export type NestResponse = Response;
export type NestNextFunction = NextFunction;
