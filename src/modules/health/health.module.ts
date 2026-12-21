import { Module } from "@nestjs/common";
import { TerminusModule } from "@nestjs/terminus";
import { RedisHealthIndicator } from "@nestjs-redis/health-indicator";

import { EmailModule } from "~/core/email/email.module.js";

import { HealthController } from "./health.controller.js";

@Module({
  imports: [TerminusModule, EmailModule],
  controllers: [HealthController],
  providers: [RedisHealthIndicator],
})
export class HealthModule {}
