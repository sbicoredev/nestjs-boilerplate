import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface MetricsHandlerOptions {
  path: string;
  /** When set, requests need `Authorization: Bearer <token>`. */
  token?: string;
  /** Writes the Prometheus exposition format into the response. */
  serve: (req: IncomingMessage, res: ServerResponse) => void;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Constant-time token check (hashing first equalises the lengths). */
export function isAuthorized(
  authorization: string | undefined,
  token: string
): boolean {
  const presented = authorization?.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : "";
  return timingSafeEqual(digest(presented), digest(token));
}

/**
 * Request listener of the dedicated metrics port. Anything but GET/HEAD on
 * the configured path is a 404/405, so the port exposes nothing else.
 */
export function createMetricsRequestListener(options: MetricsHandlerOptions) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const [path] = (req.url ?? "").split("?");
    if (path !== options.path) {
      res.writeHead(404).end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    if (
      options.token &&
      !isAuthorized(req.headers.authorization, options.token)
    ) {
      res
        .writeHead(401, { "WWW-Authenticate": 'Bearer realm="metrics"' })
        .end();
      return;
    }
    options.serve(req, res);
  };
}
