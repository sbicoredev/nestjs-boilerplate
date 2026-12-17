import { createServer, type Server } from "node:http";

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";

import { observabilityConfig } from "~/configs/observability.config.js";

import { prometheusExporter } from "../opentelemetry.js";
import { createMetricsRequestListener } from "./metrics-handler.js";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Serves the Prometheus endpoint on its own port, apart from the public API:
 * it is never behind the ingress, bypasses the app's guards/rate limiter on
 * purpose (a scrape must work when those are what is failing) and cannot be
 * reached through APP_ROUTE_PREFIX tricks. Exposed only when metrics are
 * enabled and the OpenTelemetry SDK is running.
 */
@Injectable()
export class MetricsServer
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(MetricsServer.name);
  private server: Server | undefined;

  constructor(
    @Inject(observabilityConfig.KEY)
    private readonly config: ConfigType<typeof observabilityConfig>
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const exporter = prometheusExporter;
    if (!(this.config.metricsEnabled && exporter)) {
      return;
    }

    const server = createServer(
      createMetricsRequestListener({
        path: this.config.metricsPath,
        token: this.config.metricsAuthToken,
        serve: (req, res) => exporter.getMetricsRequestHandler(req, res),
      })
    );
    server.requestTimeout = REQUEST_TIMEOUT_MS;
    server.headersTimeout = REQUEST_TIMEOUT_MS;
    server.maxHeadersCount = 50;

    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(this.config.metricsPort, this.config.metricsHost, () => {
          server.off("error", reject);
          resolve();
        });
      });
    } catch (error) {
      // Metrics must never stop the API from serving traffic.
      this.logger.error(
        `Metrics listener failed on ${this.config.metricsHost}:${this.config.metricsPort}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return;
    }

    this.server = server;
    this.logger.log(
      `Prometheus metrics on http://${this.config.metricsHost}:${this.config.metricsPort}${this.config.metricsPath}${
        this.config.metricsAuthToken ? " (bearer token required)" : ""
      }`
    );
    if (
      !(
        this.config.metricsAuthToken ||
        LOOPBACK_HOSTS.has(this.config.metricsHost)
      )
    ) {
      this.logger.warn(
        "The metrics endpoint is reachable without authentication. Restrict it with a NetworkPolicy/firewall, bind METRICS_HOST=127.0.0.1, or set METRICS_AUTH_TOKEN."
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const { server } = this;
    if (!server) {
      return;
    }
    this.server = undefined;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
}
