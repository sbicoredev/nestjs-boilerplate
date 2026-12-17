import { registerAs } from "@nestjs/config";
import { Expose } from "class-transformer";
import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from "class-validator";

import { OBSERVABILITY_CONFIG_TOKEN } from "~/common/constants/config.js";
import { AsBoolean } from "~/common/decorators/as-boolean.decorator.js";
import { validatedConfig } from "~/common/utils/validate-config.js";

const REGEX_PATH = /^\//u;

/**
 * Settings of the Prometheus scrape endpoint. Traces, OTLP metrics and logs
 * are configured with the standard OTEL_* variables instead (see
 * src/core/observability/opentelemetry.ts), because the SDK starts before
 * Nest and its configuration.
 */
export class ObservabilityConfig {
  /** Serve metrics for Prometheus to scrape. OTLP push is independent of it. */
  @Expose({ name: "METRICS_ENABLED" })
  @IsBoolean()
  @AsBoolean()
  @IsOptional()
  metricsEnabled: boolean = true;

  /**
   * Interface of the metrics listener. 0.0.0.0 so a pod IP can be scraped;
   * the listener is a separate port that is never routed through the public
   * ingress. Use 127.0.0.1 when a sidecar scrapes.
   */
  @Expose({ name: "METRICS_HOST" })
  @IsString()
  @IsNotEmpty()
  @IsOptional()
  metricsHost: string = "0.0.0.0";

  @Expose({ name: "METRICS_PORT" })
  @Max(65_535)
  @Min(1)
  @IsNumber()
  @IsOptional()
  metricsPort: number = 9464;

  @Expose({ name: "METRICS_PATH" })
  @Matches(REGEX_PATH, { message: "METRICS_PATH must start with '/'" })
  @IsString()
  @IsOptional()
  metricsPath: string = "/metrics";

  /**
   * When set, scrapes must send `Authorization: Bearer <token>`. Optional
   * defense in depth; a NetworkPolicy is the primary control.
   */
  @Expose({ name: "METRICS_AUTH_TOKEN" })
  @MinLength(16)
  @IsString()
  @IsOptional()
  metricsAuthToken: string | undefined;
}

export const observabilityConfig = registerAs<ObservabilityConfig>(
  OBSERVABILITY_CONFIG_TOKEN,
  () => validatedConfig(process.env, ObservabilityConfig)
);
