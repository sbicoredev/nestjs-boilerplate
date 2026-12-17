import { RequestMethod, VERSION_NEUTRAL, VersioningType } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { setupGracefulShutdown } from "@tygra/nestjs-graceful-shutdown";
import { useContainer } from "class-validator";
import compression from "compression";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";

import { AppModule } from "./app.module.js";
import { SWAGGER_PATH } from "./common/constants/config.js";
import { ENV_MAP } from "./common/constants/mappings.js";
import {
  API_HELMET_OPTIONS,
  DOCS_HELMET_OPTIONS,
} from "./common/constants/security.js";
import type { Configurations } from "./common/types.js";
import { setupOpenApi } from "./common/utils/setup-openapi.js";
import { EXPOSED_OBSERVABILITY_HEADERS } from "./core/observability/observability.constants.js";

export interface ConfiguredApp {
  /** Path the API docs UI is mounted on, or undefined when it is not mounted. */
  docsPath?: string;
}

/**
 * Applies everything that turns a bare Nest application into *this* app:
 * proxy trust, route prefix, versioning, CORS, security headers,
 * compression, class-validator DI, the dev-only API docs and graceful
 * shutdown.
 *
 * It is the single source of truth shared by `main.ts` and the e2e
 * bootstrap (`test/utils/bootstrap-app.ts`), so tests exercise the same
 * HTTP surface as production. It does not listen; callers do.
 */
export function configureApp(app: NestExpressApplication): ConfiguredApp {
  const configService = app.get(ConfigService<Configurations, true>);
  const appConfigs = configService.get("app", { infer: true });

  // configure trusted proxies for deployments behind load balancers or reverse proxies.
  // this enables accurate client IP extraction from X-Forwarded-For headers,
  // driven by APP_TRUST_PROXY — see docs/architecture/configuration.md.
  // Do NOT hardcode this to `true`: that would trust X-Forwarded-For from any
  // source, which lets a caller spoof its own IP and defeat IP-based rate limiting.
  app.set("trust proxy", appConfigs.trustProxy);

  // Set a global route prefix (e.g., '/api') for all controllers. The probe
  // routes stay at the root so orchestrators don't depend on APP_ROUTE_PREFIX.
  app.setGlobalPrefix(appConfigs.globalPrefix, {
    exclude: [
      { path: "health", method: RequestMethod.GET },
      { path: "livez", method: RequestMethod.GET },
      { path: "readyz", method: RequestMethod.GET },
    ],
  });
  // Enable URI-based API versioning (e.g., /api/v1/users).
  app.enableVersioning({
    defaultVersion: VERSION_NEUTRAL,
    type: VersioningType.URI, // '1', ['1', '2'] or VERSION_NEUTRAL allows routes without an explicit version to be accessible.
  });

  // ------------------------------
  // - Security
  // ------------------------------
  // Configure CORS to allow cross-origin requests from specified origins.
  app.enableCors({
    origin: appConfigs.corsOrigins,
    methods: appConfigs.corsAllowedMethods,
    allowedHeaders: appConfigs.corsAllowedHeaders,
    // Without this, browsers hide these response headers from front-end code.
    exposedHeaders: EXPOSED_OBSERVABILITY_HEADERS,
    credentials: true,
  });

  // Security headers. The API gets a strict CSP; only the docs UI (mounted
  // in development only) gets the permissive one it needs.
  const docsEnabled = appConfigs.environment === ENV_MAP.development;
  const apiHelmet = helmet(API_HELMET_OPTIONS);
  const docsHelmet = helmet(DOCS_HELMET_OPTIONS);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isDocsRequest =
      docsEnabled &&
      (req.path === SWAGGER_PATH || req.path.startsWith(`${SWAGGER_PATH}/`));
    return (isDocsRequest ? docsHelmet : apiHelmet)(req, res, next);
  });

  // Gzip/Brotli-negotiated response compression for JSON payloads.
  app.use(compression());

  // ------------------------------
  // - Pipes, Interceptors, Filters
  // ------------------------------
  useContainer(app.select(AppModule), { fallbackOnErrors: true });

  let docsPath: string | undefined;
  if (docsEnabled) {
    setupOpenApi(app, {
      path: SWAGGER_PATH,
      title: appConfigs.name,
    });
    docsPath = SWAGGER_PATH;
  }

  // enable graceful shutdown (always: stops accepting connections, drains
  // in-flight requests, then closes modules and runs the cleanup hook)
  setupGracefulShutdown({ app });

  return { docsPath };
}
