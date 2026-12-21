import "reflect-metadata";

import {
  ArgumentsHost,
  BadRequestException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { ValidationException } from "~/common/error/validation.exception.js";

import { HttpContext } from "../http-context/http-context.js";
import { GlobalExceptionFilter } from "./global-exception.filter.js";

/**
 * `catch()` is where every unhandled error in the app ends up, so these
 * tests exercise it directly (rather than the private `to*` helpers) to
 * match what a real request actually receives on the wire — status code,
 * headers, and the exact Problem Details body shape.
 */
describe("GlobalExceptionFilter", () => {
  let filter: GlobalExceptionFilter;
  let logger: { error: Mock };
  let httpContext: {
    getRequestId: Mock;
    getCorrelationId: Mock;
    getTraceId: Mock;
  };
  let httpAdapter: {
    getRequestUrl: Mock;
    setHeader: Mock;
    reply: Mock;
  };
  let host: ArgumentsHost;

  beforeEach(() => {
    logger = { error: vi.fn() };
    httpContext = {
      getRequestId: vi
        .fn()
        .mockReturnValue("018f0000-0000-7000-8000-000000000000"),
      getCorrelationId: vi.fn().mockReturnValue("corr-0000-0000-0000"),
      getTraceId: vi.fn().mockReturnValue("4bf92f3577b34da6a3ce929d0e0e4736"),
    };
    httpAdapter = {
      getRequestUrl: vi.fn().mockReturnValue("/api/todos/123"),
      setHeader: vi.fn(),
      reply: vi.fn(),
    };

    const httpAdapterHost = {
      httpAdapter,
    } as unknown as HttpAdapterHost;

    filter = new GlobalExceptionFilter(
      logger as unknown as Logger,
      httpContext as unknown as HttpContext,
      httpAdapterHost
    );

    host = {
      getType: () => "http",
      switchToHttp: () => ({
        getRequest: () => ({
          id: "018f0000-0000-7000-8000-000000000000",
          method: "GET",
        }),
        getResponse: () => ({}),
      }),
    } as unknown as ArgumentsHost;
  });

  it("sets the Problem Details content type on every response", () => {
    filter.catch(new BadRequestException("bad input"), host);

    expect(httpAdapter.setHeader).toHaveBeenCalledWith(
      {},
      "Content-Type",
      "application/problem+json"
    );
  });

  it("maps a generic HttpException to a status-derived title and HTTP_ERROR code", () => {
    filter.catch(new BadRequestException("bad input"), host);

    const [, body, status] = httpAdapter.reply.mock.calls[0] ?? [];
    expect(status).toBe(400);
    expect(body).toEqual(
      expect.objectContaining({
        type: "about:blank",
        title: "Bad Request",
        status: 400,
        detail: "bad input",
        instance: "/api/todos/123",
        code: "HTTP_ERROR",
        requestId: "018f0000-0000-7000-8000-000000000000",
      })
    );
    expect(body.timestamp).toEqual(expect.any(String));
  });

  it("derives a urn:problem type and title from a domain-error code carried on an HttpException", () => {
    const domainError = {
      code: "todo.not_found",
      message: "Todo with id abc was not found",
      metadata: { id: "abc" },
    };

    filter.catch(new NotFoundException(domainError), host);

    const [, body, status] = httpAdapter.reply.mock.calls[0] ?? [];
    expect(status).toBe(404);
    expect(body).toEqual(
      expect.objectContaining({
        type: "urn:problem:todo:not-found",
        title: "Not Found",
        status: 404,
        detail: "Todo with id abc was not found",
        code: "todo.not_found",
      })
    );
  });

  it("maps ValidationException to VALIDATION_ERROR with per-field errors flattened onto the body", () => {
    const validationErrors = [
      {
        property: "title",
        constraints: { isNotEmpty: "title should not be empty" },
      },
    ];

    filter.catch(new ValidationException(validationErrors), host);

    const [, body, status] = httpAdapter.reply.mock.calls[0] ?? [];
    expect(status).toBe(422);
    expect(body).toEqual(
      expect.objectContaining({
        title: "Validation Failed",
        status: 422,
        code: "VALIDATION_ERROR",
        detail: "One or more fields failed validation.",
      })
    );
    expect(body.errors).toEqual({
      title: ["title should not be empty"],
    });
  });

  it("treats a hand-thrown UnprocessableEntityException as an ordinary 422, not a validation failure", () => {
    filter.catch(new UnprocessableEntityException("Cannot process this"), host);

    const [, body, status] = httpAdapter.reply.mock.calls[0] ?? [];
    expect(status).toBe(422);
    expect(body).toEqual(
      expect.objectContaining({
        title: "Unprocessable Entity",
        code: "HTTP_ERROR",
        detail: "Cannot process this",
      })
    );
    expect(body).not.toHaveProperty("errors");
  });

  it("keeps its own message for a ServiceUnavailableException that isn't a health check", () => {
    filter.catch(
      new ServiceUnavailableException("Payments provider is down"),
      host
    );

    const [, body, status] = httpAdapter.reply.mock.calls[0] ?? [];
    expect(status).toBe(503);
    expect(body).toEqual(
      expect.objectContaining({
        code: "HTTP_ERROR",
        detail: "Payments provider is down",
      })
    );
    expect(body).not.toHaveProperty("checks");
    // an ordinary 5xx is logged with its stack, not as a failed health check
    expect(logger.error.mock.calls[0]?.[0]).toContain("failed with 503");
  });

  it("maps ServiceUnavailableException to INTERNAL_ERROR and surfaces the per-indicator breakdown, and logs it", () => {
    const healthResult = {
      status: "error",
      error: { database: { status: "down" } },
      details: { database: { status: "down" } },
    };

    filter.catch(new ServiceUnavailableException(healthResult), host);

    const [, body, status] = httpAdapter.reply.mock.calls[0] ?? [];
    expect(status).toBe(503);
    expect(body).toEqual(
      expect.objectContaining({
        type: "about:blank",
        title: "Service Unavailable",
        status: 503,
        code: "INTERNAL_ERROR",
      })
    );
    expect(body.checks).toEqual(healthResult.details);
    expect(logger.error).toHaveBeenCalled();
  });

  it("maps a non-HttpException (unexpected) error to a generic 500 without leaking its message", () => {
    filter.catch(new Error("secret internal detail"), host);

    const [, body, status] = httpAdapter.reply.mock.calls[0] ?? [];
    expect(status).toBe(500);
    expect(body).toEqual(
      expect.objectContaining({
        type: "about:blank",
        title: "Internal Server Error",
        status: 500,
        code: "INTERNAL_ERROR",
        detail: "An unexpected error occurred.",
      })
    );
    expect(JSON.stringify(body)).not.toContain("secret internal detail");
  });

  it("logs and skips reply entirely for a non-HTTP execution context (e.g. an RPC/WS host)", () => {
    const nonHttpHost = {
      getType: () => "rpc",
    } as unknown as ArgumentsHost;

    filter.catch(new Error("boom"), nonHttpHost);

    expect(logger.error).toHaveBeenCalledWith(
      "Unhandled non-HTTP exception",
      expect.any(Error)
    );
    expect(httpAdapter.reply).not.toHaveBeenCalled();
  });

  describe("5xx logging", () => {
    it("logs an unexpected error with its stack and the request id, but not to the client", () => {
      const error = new Error("secret internal detail");

      filter.catch(error, host);

      expect(logger.error).toHaveBeenCalledTimes(1);
      const [message, stack] = logger.error.mock.calls[0] ?? [];
      expect(message).toContain("GET /api/todos/123 failed with 500");
      expect(message).toContain(
        "requestId=018f0000-0000-7000-8000-000000000000"
      );
      expect(message).toContain("secret internal detail");
      expect(stack).toBe(error.stack);
      const [, body] = httpAdapter.reply.mock.calls[0] ?? [];
      expect(JSON.stringify(body)).not.toContain("secret internal detail");
    });

    it("logs a thrown non-Error value without a stack", () => {
      filter.catch("just a string", host);

      const [message, stack] = logger.error.mock.calls[0] ?? [];
      expect(message).toContain("just a string");
      expect(stack).toBeUndefined();
    });

    it("also logs explicit 5xx HttpExceptions", () => {
      filter.catch(new InternalServerErrorException("boom"), host);

      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error.mock.calls[0]?.[0]).toContain("failed with 500");
    });

    it("logs a failed health check once, with the indicator breakdown", () => {
      filter.catch(
        new ServiceUnavailableException({
          status: "error",
          error: { database: { status: "down" } },
          details: { database: { status: "down" } },
        }),
        host
      );

      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.error.mock.calls[0]?.[0]).toContain("database");
    });

    it("does not log 4xx responses", () => {
      filter.catch(new BadRequestException("nope"), host);
      filter.catch(new NotFoundException("nope"), host);
      expect(logger.error).not.toHaveBeenCalled();
    });
  });
});
