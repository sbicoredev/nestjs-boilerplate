import v8 from "node:v8";

import { Controller, Get } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorFunction,
  HealthIndicatorService,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator,
} from "@nestjs/terminus";
import { SkipThrottle } from "@nestjs/throttler";
import { InjectRedis } from "@nestjs-redis/client";
import { RedisHealthIndicator } from "@nestjs-redis/health-indicator";
import type { RedisClientType } from "redis";

import { REDIS_RATELIMITER_CONN } from "~/common/constants/redis.js";
import { Public } from "~/common/decorators/public.decorator.js";
import { EmailQueue } from "~/core/email/email.queue.js";

const QUEUE_CHECK_TIMEOUT_MS = 5000;

// Probes must answer even when everything they report on is down: they are
// public (no token) and never throttled (the rate limiter's Redis may be
// exactly what is down), and the HTTP cache is opt-in so they are never cached.
@ApiTags("Health")
@Controller()
@Public()
@SkipThrottle()
export class HealthController {
  constructor(
    private readonly healthCheckService: HealthCheckService,
    private readonly memoryHealthIndicator: MemoryHealthIndicator,
    private readonly databaseHealthIndicator: TypeOrmHealthIndicator,
    private readonly redisHealthIndicator: RedisHealthIndicator,
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly emailQueue: EmailQueue,
    @InjectRedis(REDIS_RATELIMITER_CONN)
    private readonly redisRatelimitClient: RedisClientType
  ) {}

  @Get("health")
  @HealthCheck()
  async checkHealth() {
    const heapLimitBytes = v8.getHeapStatistics().heap_size_limit;

    const checkList: HealthIndicatorFunction[] = [
      () =>
        this.memoryHealthIndicator.checkHeap(
          "memory_heap",
          heapLimitBytes * 0.7
        ), // 70% of heapLimit
      () =>
        this.memoryHealthIndicator.checkRSS("memory_rss", heapLimitBytes * 0.8), // 80% of heapLimit
      () =>
        this.databaseHealthIndicator.pingCheck("database", { timeout: 5000 }),
      () =>
        this.redisHealthIndicator.isHealthy("redis-ratelimit", {
          client: this.redisRatelimitClient,
        }),
      () => this.checkEmailQueue(),
    ];
    const healthCheckResult = await this.healthCheckService.check(checkList);
    return {
      status: healthCheckResult.status,
      checks: healthCheckResult.details || {},
    };
  }

  /**
   * BullMQ talks to Redis over its own client, which can fail on its own
   * (every connection here shares REDIS_URL, so the rate-limit ping above
   * already proves the server is reachable). Reports the job counts too: a
   * growing `failed` or `waiting` is how a dead worker or a broken mail
   * server shows up. The counts are informational and never mark it down.
   */
  private async checkEmailQueue() {
    const indicator = this.healthIndicatorService.check("queue-email");
    try {
      return indicator.up(await this.emailQueue.counts(QUEUE_CHECK_TIMEOUT_MS));
    } catch (error) {
      return indicator.down({
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  @Get("readyz")
  @HealthCheck()
  readyz() {
    // Deliberately lighter than /health: only checks the one dependency that
    // actually determines whether this instance can serve traffic (the
    // database). Memory/Redis-ratelimit are omitted here on purpose — a
    // rate-limiter Redis blip shouldn't pull an otherwise-healthy pod out of
    // rotation the way a real DB outage should.
    return this.healthCheckService.check([
      () =>
        this.databaseHealthIndicator.pingCheck("database", { timeout: 5000 }),
    ]);
  }

  @Get("livez")
  livez() {
    // Deliberately static: liveness should only answer "is the process
    // alive," not "are dependencies reachable" — a downed dependency should
    // trigger readiness failure (taking the pod out of rotation), not a
    // liveness failure (which would restart the pod and likely not help).
    return { status: "ok" };
  }
}
