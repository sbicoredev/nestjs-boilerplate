import { Global, Logger, Module, type Provider, Scope } from "@nestjs/common";
import { INQUIRER } from "@nestjs/core";
import { type Params, LoggerModule as PinoModule } from "nestjs-pino";
import pino from "pino";

import { appConfig } from "~/configs/app.config.js";
import type { Configurations } from "~/configs/configurations.js";

import { resolveRequestIds } from "../context/request-ids.js";
import { logContextMixin } from "./log-context.js";
import { pathOnly, sanitizeQuery, sanitizeUrl } from "./sanitize-url.js";

// remove value of these paths from logs
export const loggingRedactPaths = [
  "req.headers.authorization",
  "req.headers.proxy-authorization",
  "req.headers.x-api-key",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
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
        // `?token=...` style secrets are masked in the url and the query.
        url: sanitizeUrl(req.url),
        query: sanitizeQuery(req.query),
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

/** pino-pretty settings for local development. */
const PRETTY_TRANSPORT = {
  target: "pino-pretty",
  options: {
    colorize: true,
    singleLine: true,
    ignore: "pid,hostname",
    messageFormat: "[{context}] {msg}",
  },
} as const;

/**
 * Where log lines go.
 *
 * - console:       pino-pretty in a worker thread (development).
 * - json / opentelemetry: one JSON object per line on stdout, written
 *   asynchronously (`sync: false`) so a slow stdout pipe cannot stall the
 *   event loop. pino flushes the buffer on exit. `opentelemetry`
 *   additionally ships the records over OTLP (see opentelemetry.ts).
 */
export function buildDestination(logService: string):
  | { transport: typeof PRETTY_TRANSPORT }
  | {
      stream: pino.DestinationStream;
      formatters: pino.LoggerOptions["formatters"];
    } {
  if (logService === "console") {
    return { transport: PRETTY_TRANSPORT };
  }
  return {
    stream: pino.destination({ dest: 1, sync: false }),
    // "level":"info" rather than "level":30, which log backends parse as-is.
    formatters: { level: (label) => ({ level: label }) },
  };
}

type HttpReq = Parameters<typeof resolveRequestIds>[0] & {
  method?: string;
  url?: string;
};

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
      useFactory: (appConfigs: Configurations["app"]) => {
        if (
          appConfigs.logService === "console" &&
          (appConfigs.environment === "production" ||
            appConfigs.environment === "staging")
        ) {
          process.stderr.write(
            `${JSON.stringify({
              level: "warn",
              context: "Logger",
              msg: "APP_LOG_SERVICE=console prints colourised text. Use json (or opentelemetry) in staging/production so log collectors can parse and correlate lines.",
            })}\n`
          );
        }

        const { stream, ...destination } = buildDestination(
          appConfigs.logService
        ) as { stream?: pino.DestinationStream };

        const options = {
          level: appConfigs.logLevel,
          autoLogging: appConfigs.environment !== "test",
          // The id comes from the same resolver the CLS middleware uses, so
          // the access log, the error body and the response header always
          // agree, regardless of middleware order.
          genReqId: (req: Parameters<typeof resolveRequestIds>[0]) =>
            resolveRequestIds(req).requestId,
          customAttributeKeys: { reqId: "request_id" },
          mixin: logContextMixin,
          // correlation_id, trace_id and span_id come from `mixin` above.
          customProps: () => ({ context: "HttpRequest" }),
          customLogLevel: (
            _: unknown,
            res: { statusCode: number },
            err?: Error
          ) => {
            if (res.statusCode >= 500 || err) {
              return "error" as const;
            }
            if (res.statusCode >= 400) {
              return "warn" as const;
            }
            return "info" as const;
          },
          quietReqLogger: true,
          customSuccessMessage(
            req: HttpReq,
            res: {
              statusMessage?: string;
              statusCode: number;
              getHeader: (name: string) => unknown;
            },
            responseTime: number
          ) {
            return `Request: ${req.id} ${req.method} ${sanitizeUrl(req.url)} "${res.statusMessage}" req-length=${req.headers["content-length"] ?? 0} status=${res.statusCode} res-length=${res.getHeader("content-length") ?? 0} duration=${responseTime}ms`;
          },
          customErrorMessage(
            req: HttpReq,
            res: { statusCode: number; getHeader: (name: string) => unknown },
            error: Error
          ) {
            return `Request: ${req.id} ${req.method} ${pathOnly(req.url)} "${error.message}" req-length=${req.headers["content-length"] ?? 0} status=${res.statusCode} res-length=${res.getHeader("content-length") ?? 0}`;
          },
          serializers: buildSerializers(appConfigs.debug),
          redact: { paths: loggingRedactPaths },
          ...destination,
        };

        return {
          forRoutes: ["/"],
          exclude: ["/health{z}", "/ready{z}", "/live{z}"],
          pinoHttp: stream ? [options, stream] : options,
        } as Params;
      },
    }),
  ],
  providers: [loggerProvider],
  exports: [loggerProvider],
})
export class LoggerModule {}
