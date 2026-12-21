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
} from "~/common/constants/config.js";

import type { AppConfig } from "./app.config.js";
import type { AuthConfig } from "./auth.config.js";
import type { CacheConfig } from "./cache.config.js";
import type { DatabaseConfig } from "./database.config.js";
import type { EmailConfig } from "./email.config.js";
import type { ObservabilityConfig } from "./observability.config.js";
import type { QueueConfig } from "./queue.config.js";
import type { RatelimiterConfig } from "./ratelimiter.config.js";
import type { RedisConfig } from "./redis.config.js";

/** Every validated config, by token. `Configurations["app"]` is an `AppConfig`. */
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
