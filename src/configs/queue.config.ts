import { registerAs } from "@nestjs/config";
import { Expose } from "class-transformer";
import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";

import { QUEUE_CONFIG_TOKEN } from "~/common/constants/config.js";
import { AsBoolean } from "~/common/decorators/as-boolean.decorator.js";
import { validatedConfig } from "~/common/utils/validate-config.js";

export class QueueConfig {
  /** Redis database index for BullMQ (keep it apart from cache/rate-limit). */
  @Expose({ name: "QUEUE_DB" })
  @Max(100)
  @Min(0)
  @IsNumber()
  @IsOptional()
  db: number = 2;

  /** Redis key prefix for every BullMQ key. */
  @Expose({ name: "QUEUE_PREFIX" })
  @IsString()
  @IsNotEmpty()
  @IsOptional()
  prefix: string = "bull";

  /**
   * Whether this process consumes jobs. Set to false on API-only replicas
   * when workers run as a separate deployment.
   */
  @Expose({ name: "QUEUE_WORKER_ENABLED" })
  @IsBoolean()
  @AsBoolean()
  @IsOptional()
  workerEnabled: boolean = true;

  /** Jobs processed in parallel by this process's worker. */
  @Expose({ name: "QUEUE_CONCURRENCY" })
  @Max(100)
  @Min(1)
  @IsNumber()
  @IsOptional()
  concurrency: number = 5;
}

export const queueConfig = registerAs<QueueConfig>(QUEUE_CONFIG_TOKEN, () =>
  validatedConfig(process.env, QueueConfig)
);
