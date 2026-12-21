export const APP_CONFIG_TOKEN = "app";
export const DB_CONFIG_TOKEN = "database";
export const REDIS_CONFIG_TOKEN = "redis";
export const CACHE_CONFIG_TOKEN = "cache";
export const RATELIMITER_CONFIG_TOKEN = "ratelimiter";
export const EMAIL_CONFIG_TOKEN = "email";
export const AUTH_CONFIG_TOKEN = "auth";
export const QUEUE_CONFIG_TOKEN = "queue";
export const OBSERVABILITY_CONFIG_TOKEN = "observability";
export const SWAGGER_PATH = "/docs";

/**
 * Environments where unsafe defaults must not apply: a missing secret or mail
 * server fails the boot instead of falling back to a development value.
 */
export const STRICT_ENVIRONMENTS: ReadonlySet<string> = new Set([
  "production",
  "staging",
]);
