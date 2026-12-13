import type { ConnectionOptions } from "bullmq";

const DEFAULT_REDIS_PORT = 6379;
const SUPPORTED_PROTOCOLS = new Set(["redis:", "rediss:"]);

/**
 * Turns `REDIS_URL` (`redis[s]://[user[:password]@]host[:port]`) into plain
 * BullMQ connection options.
 *
 * BullMQ is configured with plain options and builds its own client from
 * them. Since BullMQ 6, `ioredis` is an *optional peer* that BullMQ
 * `require()`s lazily, so it must be a direct dependency of this app (see
 * package.json) or the queue fails at runtime with "could not load the
 * optional 'ioredis' package". The database index always comes from `db`
 * (QUEUE_DB), exactly like the cache and rate-limit connections choose
 * theirs; a path in the URL is ignored.
 */
export function parseRedisUrl(url: string, db: number): ConnectionOptions {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (error) {
    throw new Error("REDIS_URL is not a valid URL.", { cause: error });
  }
  if (!SUPPORTED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(
      `REDIS_URL must use the redis:// or rediss:// scheme (got "${parsed.protocol}//").`
    );
  }

  const username = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);

  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : DEFAULT_REDIS_PORT,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    db,
    ...(parsed.protocol === "rediss:" ? { tls: {} } : {}),
  };
}
