import { Injectable, type NestMiddleware } from "@nestjs/common";
import type { UpDownCounter } from "@opentelemetry/api";

import type {
  NestNextFunction,
  NestRequest,
  NestResponse,
} from "~/common/types.js";

import { MetricsService } from "./metrics.service.js";

const KNOWN_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

/**
 * `http.server.active_requests` (OTel semconv, opt-in): requests currently
 * being processed. The http instrumentation does not emit it. It is the
 * saturation signal of RED/USE dashboards: a flat latency with a growing
 * in-flight count means a queue is building up somewhere downstream.
 *
 * Attributes are method and scheme only (never the path), and unknown
 * methods collapse to `_OTHER`, as the semantic conventions require.
 */
@Injectable()
export class ActiveRequestsMiddleware implements NestMiddleware {
  private readonly activeRequests: UpDownCounter;

  constructor(metricsService: MetricsService) {
    this.activeRequests = metricsService.upDownCounter(
      "http.server.active_requests",
      {
        description: "Number of in-flight HTTP server requests.",
        unit: "{request}",
      }
    );
  }

  use(req: NestRequest, res: NestResponse, next: NestNextFunction): void {
    const attributes = {
      "http.request.method": KNOWN_METHODS.has(req.method)
        ? req.method
        : "_OTHER",
      "url.scheme": req.protocol,
    };
    this.activeRequests.add(1, attributes);
    // 'close' fires exactly once, also when the client aborts.
    res.once("close", () => this.activeRequests.add(-1, attributes));
    next();
  }
}
