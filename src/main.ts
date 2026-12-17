// biome-ignore assist/source/organizeImports: opentelemetry must be imported (and loads .env) before everything else
import { startTelemetry } from "~/core/observability/opentelemetry.js";

import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger as PinoLogger } from "nestjs-pino";
import { ConfigService } from "@nestjs/config";

import { AppModule } from "./app.module.js";
import { configureApp } from "./app.setup.js";
import type { Configurations } from "./common/types.js";

async function bootstrap() {
  // Start the OTel SDK before the app is created. opentelemetry.ts was
  // imported first, so its instrumentations are already registered.
  startTelemetry();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(PinoLogger));

  const { docsPath } = configureApp(app);

  const { port } = app
    .get(ConfigService<Configurations, true>)
    .get("app", { infer: true });
  await app.listen(port);

  return { app, docsPath };
}

bootstrap()
  .then(async ({ app, docsPath }) => {
    // Through Nest's logger (pino), so these lines are JSON like the rest.
    const logger = new Logger("Bootstrap");
    const url = await app.getUrl();
    logger.log(`Server listening on ${url}`);
    if (docsPath) {
      logger.log(`Scalar OpenAPI is running on: ${url}${docsPath}`);
    }
  })
  .catch((err) => {
    console.error("Failed to start the application:", err);
    // A failed boot must be visible to the process supervisor (Docker,
    // Kubernetes, systemd) as a non-zero exit, not a clean exit 0.
    process.exit(1);
  });
