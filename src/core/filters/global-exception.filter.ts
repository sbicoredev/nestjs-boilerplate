import { STATUS_CODES } from "node:http";

import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { trace } from "@opentelemetry/api";

import type { ProblemDetails } from "~/common/error/problem-details.js";
import { ValidationException } from "~/common/error/validation.exception.js";
import type { NestRequest, NestResponse } from "~/common/types.js";
import { formatValidationErrors } from "~/common/utils/format-validation-errors.js";
import { snakeToTitleCase } from "~/common/utils/string-helper.js";

import { HttpContext } from "../http-context/http-context.js";
import { sanitizeUrl } from "../observability/logger/sanitize-url.js";
import { recordSpanError } from "../observability/tracing/tracing.service.js";

type TerminusHealthCheckResult = {
  status: string;
  info?: Record<string, unknown>;
  error?: Record<string, unknown>;
  details?: Record<string, unknown>;
};

const PROBLEM_DETAILS_CONTENT_TYPE = "application/problem+json";

/**
 * Catches every unhandled exception in the app and translates it into an
 * RFC 9457 Problem Details response — the single place that decides what
 * shape errors take on the wire, so individual controllers/services never
 * have to think about HTTP response formatting.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly problemTypeBase = "urn:problem";
  constructor(
    private readonly logger: Logger,
    private readonly httpContext: HttpContext,
    private readonly httpAdapterHost: HttpAdapterHost
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== "http") {
      this.logger.error("Unhandled non-HTTP exception", exception);
      return;
    }
    // In certain situations `httpAdapter` might not be available in the
    // constructor method, thus we should resolve it here.
    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<NestRequest>();
    const res = ctx.getResponse<NestResponse>();
    const requestUrl = httpAdapter.getRequestUrl(req);

    const { extensions, ...problem } = this.toProblemDetails(
      exception,
      requestUrl
    );
    const problemDetails = {
      ...problem,
      timestamp: new Date().toISOString(),
      requestId: this.httpContext.getRequestId(),
      // Quote these to support: they find the exact trace and every log
      // line of the business transaction.
      correlationId: this.httpContext.getCorrelationId(),
      traceId: this.httpContext.getTraceId(),
      ...(extensions || {}),
    };

    if (problemDetails.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logServerError(exception, problemDetails, req, requestUrl);
    }

    httpAdapter.setHeader(res, "Content-Type", PROBLEM_DETAILS_CONTENT_TYPE);
    httpAdapter.reply(res, problemDetails, problemDetails.status);
  }

  /**
   * Every 5xx is a bug or an outage, and the response deliberately hides
   * the cause from the client — so the cause must reach the logs, with the
   * stack and the request id needed to find the matching request.
   * A failed health check is logged with its per-indicator breakdown instead
   * of a stack, since the failing dependency is what matters.
   */
  private logServerError(
    exception: unknown,
    problem: { status: number; requestId?: string },
    req: NestRequest,
    requestUrl: string
  ): void {
    const healthResult =
      exception instanceof ServiceUnavailableException
        ? this.asTerminusResult(exception.getResponse())
        : undefined;
    if (healthResult) {
      this.logger.error(
        `Health check failed: ${Object.keys(healthResult.error ?? {}).join(", ") || "unknown indicator"}`,
        healthResult.details
      );
      return;
    }
    // Put the failure on the trace too (message, type, stack as an event).
    const span = trace.getActiveSpan();
    if (span) {
      recordSpanError(span, exception);
    }
    const reason =
      exception instanceof Error ? exception.message : String(exception);
    const stack = exception instanceof Error ? exception.stack : undefined;
    this.logger.error(
      `${req.method} ${sanitizeUrl(requestUrl)} failed with ${problem.status} (requestId=${problem.requestId}): ${reason}`,
      stack
    );
  }

  /** Routes an exception to the handler that knows its specific shape. */
  private toProblemDetails(
    exception: unknown,
    requestPath: string
  ): ProblemDetails {
    if (exception instanceof ValidationException) {
      return this.fromValidationException(exception, requestPath);
    }
    if (exception instanceof ServiceUnavailableException) {
      // Only a Terminus health-check result is a readiness failure. Any other
      // 503 is an ordinary HttpException and keeps its own message.
      const healthResult = this.asTerminusResult(exception.getResponse());
      if (healthResult) {
        return this.fromHealthCheckFailure(healthResult, requestPath);
      }
    }
    if (exception instanceof HttpException) {
      return this.fromHttpException(exception, requestPath);
    }
    return this.fromUnknown(exception, requestPath);
  }

  /** Anything Nest itself throws (guards, pipes we didn't customize, 404 route, etc.) */
  private fromHttpException(
    exception: HttpException,
    instance: string
  ): ProblemDetails {
    const response = exception.getResponse();
    const status = exception.getStatus();
    const { message } = exception;

    let type = "about:blank";
    let title = STATUS_CODES[status] ?? "Bad Request";
    let code = "HTTP_ERROR";

    if (typeof response === "object") {
      const { code: domainCode } = response as { code?: unknown };
      if (typeof domainCode === "string") {
        code = domainCode;
        type = this.toProblemTypeUrn(code);
        title = code.includes(".")
          ? snakeToTitleCase(code.split(".")[1] ?? title)
          : title;
      }
    }

    return { type, title, status, detail: message, instance, code };
  }

  private fromValidationException(
    exception: ValidationException,
    instance: string
  ): ProblemDetails {
    return {
      type: "about:blank",
      title: "Validation Failed",
      status: exception.getStatus(),
      detail: "One or more fields failed validation.",
      instance,
      code: "VALIDATION_ERROR",
      extensions: {
        errors: formatValidationErrors(exception.errors),
      },
    };
  }

  private fromHealthCheckFailure(
    healthResult: TerminusHealthCheckResult,
    instance: string
  ): ProblemDetails {
    return {
      type: "about:blank",
      title: "Service Unavailable",
      status: HttpStatus.SERVICE_UNAVAILABLE,
      detail:
        "One or more critical infrastructure dependencies failed the readiness check.",
      instance,
      code: "INTERNAL_ERROR",
      extensions: {
        checks: healthResult.details,
      },
    };
  }

  /** Catch-all for anything that isn't a recognized HttpException — never
   * leaks the original error's message, since it may contain internal
   * detail the client has no business seeing. */
  private fromUnknown(_exception: unknown, instance: string): ProblemDetails {
    return {
      type: "about:blank",
      title: "Internal Server Error",
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      detail: "An unexpected error occurred.",
      instance,
      code: "INTERNAL_ERROR",
    };
  }

  /** Narrows an unknown exception response body to Terminus's health-check
   * result shape, without assuming it actually came from Terminus. */
  private asTerminusResult(body: unknown) {
    if (typeof body !== "object" || body === null) {
      return;
    }
    const candidate = body as Partial<TerminusHealthCheckResult>;
    const hasIndicatorBreakdown =
      typeof candidate.info === "object" ||
      typeof candidate.error === "object" ||
      typeof candidate.details === "object";

    if (typeof candidate.status !== "string" || !hasIndicatorBreakdown) {
      return;
    }

    return candidate as TerminusHealthCheckResult;
  }

  private toProblemTypeUrn(code: string): string {
    // catalog.product_not_found -> urn:problem:catalog:product-not-found
    return `${this.problemTypeBase}:${code.replace(/\./gu, ":").replace(/_/gu, "-")}`;
  }
}
