const DEFAULT_REDIS_PORT = 6379;
const SUPPORTED_PROTOCOLS = new Set(["redis:", "rediss:"]);

function parse(url: string): URL {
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
  if (parsed.search || parsed.hash) {
    // No consumer reads them, so accepting them would hide a setting that
    // never takes effect.
    throw new Error(
      "REDIS_URL must not contain a query string or fragment; they are not supported."
    );
  }
  return parsed;
}

/**
 * Checks `REDIS_URL` (`redis[s]://[user[:password]@]host[:port]`) and throws
 * a readable error if it can't be used. Called when the config loads, so a bad
 * URL stops the boot instead of surfacing later as a cache or rate limiter
 * that quietly degrades.
 *
 * The database index never comes from the URL: each consumer picks its own
 * (CACHE_DB, RATELIMIT_DB, QUEUE_DB), so a path in the URL is ignored.
 */
export function assertValidRedisUrl(url: string): void {
  parse(url);
}

/**
 * The URL for node-redis based clients (cache and rate limiter), with the
 * database index set. Credentials stay percent-encoded exactly as given.
 */
export function redisUrlForDb(url: string, db: number): string {
  const parsed = parse(url);
  parsed.pathname = `/${db}`;
  return parsed.toString();
}

/**
 * Plain connection options for BullMQ, which builds its own ioredis client
 * (since BullMQ 6 `ioredis` is an optional peer, so it is a direct dependency
 * in package.json; without it the queue fails at runtime).
 */
export function redisConnectionOptions(url: string, db: number) {
  const parsed = parse(url);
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
