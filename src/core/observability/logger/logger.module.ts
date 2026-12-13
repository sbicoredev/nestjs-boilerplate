import { Global, Logger, Module, type Provider, Scope } from "@nestjs/common";
import { INQUIRER } from "@nestjs/core";
import { LoggerModule as PinoModule } from "nestjs-pino";
import { TransportPipelineOptions } from "pino";

import type { Configurations } from "~/common/types.js";
import { appConfig } from "~/configs/app.config.js";

// remove value of these paths from logs
export const loggingRedactPaths = [
  "req.headers.authorization",
  "req.headers.proxy-authorization",
  "req.headers.x-api-key",
  "req.body.token",
  "req.body.refreshToken",
  "req.body.email",
  "req.body.password",
  "req.body.oldPassword",
  "req.body.newPassword",
  "req.body.accessToken",
];

/**
 * Serializers for pino-http's `req` / `res` log fields.
 *
 * There is deliberately NO `err` serializer. Pino wraps a custom `err`
 * serializer so that it receives the *already serialised* error (a plain
 * `{ type, message, stack }` object), not an `Error` instance, so a custom
 * one that checks `instanceof Error` silently turns every error into
 * `{ message: "[object Object]" }` and drops the stack. Pino's built-in `err`
 * serializer already emits type, message, stack and the `cause` chain, which
 * is what makes a logged 500 diagnosable (see logger.module.spec.ts).
 */
export function buildSerializers(debug: boolean) {
  return {
    req: (req: {
      id: string;
      method: string;
      url: string;
      query: unknown;
      params: unknown;
      headers: Record<string, unknown>;
      raw: { body?: unknown };
    }) => {
      const {
        host,
        connection,
        "user-agent": userAgent,
        "x-request-id": requestIdHeader,
      } = req.headers;
      // An allow-list, not a deny-list: headers such as Authorization or
      // Cookie are never logged because they are never copied.
      return {
        id: req.id,
        method: req.method,
        url: req.url,
        query: req.query,
        params: req.params,
        headers: {
          host,
          connection,
          "x-request-id": requestIdHeader,
          "user-agent": userAgent,
        },
        ...(debug ? { body: req.raw.body } : {}),
      };
    },
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
  };
}

const loggerProvider: Provider = {
  provide: Logger,
  scope: Scope.TRANSIENT,
  inject: [INQUIRER],
  useFactory: (parent: object) => new Logger(parent.constructor.name),
};

@Global()
@Module({
  imports: [
    PinoModule.forRootAsync({
      inject: [appConfig.KEY],
      useFactory: async (appConfigs: Configurations["app"]) => ({
        forRoutes: ["/"],
        exclude: ["/health{z}", "/ready{z}", "/live{z}"],
        pinoHttp: {
          level: appConfigs.logLevel,
          autoLogging: appConfigs.environment !== "test",
          customProps: () => ({ context: "HttpRequest" }),
          customLogLevel: (_, res, err) => {
            if (res.statusCode >= 500 || err) {
              return "error";
            }
            if (res.statusCode >= 400) {
              return "warn";
            }
            return "info";
          },
          quietReqLogger: true,
          // quietResLogger: true,
          customSuccessMessage(req, res, responseTime) {
            return `Request: ${req.id} ${req.method} ${req.url} "${res.statusMessage}" req-length=${req.headers["content-length"] ?? 0} status=${res.statusCode} res-length=${res.getHeader("content-length") ?? 0} duration=${responseTime}ms`;
          },
          customErrorMessage(req, res, error) {
            return `Request: ${req.id} ${req.method} ${req.url} "${error.message}" req-length=${req.headers["content-length"] ?? 0} status=${res.statusCode} res-length=${res.getHeader("content-length") ?? 0}`;
          },
          serializers: buildSerializers(appConfigs.debug),
          redact: { paths: loggingRedactPaths },
          transport: {
            targets: [
              {
                ...(appConfigs.logService === "console"
                  ? {
                      target: "pino-pretty",
                      options: {
                        colorize: true,
                        singleLine: true,
                        ignore: "pid,hostname",
                        messageFormat: "[{context}] {msg}",
                      },
                    }
                  : ({} as TransportPipelineOptions)),
              },
              {
                ...(appConfigs.logService === "opentelemetry"
                  ? {
                      level: appConfigs.logLevel,
                      target: "pino-opentelemetry-transport",
                    }
                  : ({} as TransportPipelineOptions)),
              },
            ],
          },
        },
      }),
    }),
  ],
  providers: [loggerProvider],
  exports: [loggerProvider],
})
export class LoggerModule {}
