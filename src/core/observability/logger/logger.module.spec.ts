import pino from "pino";
import { describe, expect, it } from "vitest";

import { buildSerializers, loggingRedactPaths } from "./logger.module.js";

describe("buildSerializers", () => {
  const request = {
    id: "req-1",
    method: "GET",
    url: "/api/todos",
    query: { page: "1" },
    params: {},
    headers: {
      host: "localhost",
      connection: "keep-alive",
      "user-agent": "vitest",
      "x-request-id": "req-1",
      authorization: "Bearer super-secret",
      cookie: "session=super-secret",
    },
    raw: { body: { title: "hello" } },
  };

  it("does not define an `err` serializer, so pino's own keeps the stack", () => {
    // A custom `err` serializer receives pino's already-serialised object, not
    // an Error, and the previous one turned it into "[object Object]".
    expect(buildSerializers(false)).not.toHaveProperty("err");
  });

  it("really does print the stack of a logged Error (pino with these serializers)", () => {
    const lines: string[] = [];
    const logger = pino(
      { serializers: buildSerializers(false) },
      { write: (chunk: string) => lines.push(chunk) }
    );

    logger.error({ err: new TypeError("bad thing") }, "request failed");

    const [line] = lines;
    const logged = JSON.parse(line ?? "{}");
    const loggedError = logged.err;
    expect(loggedError.type).toBe("TypeError");
    expect(loggedError.message).toBe("bad thing");
    expect(loggedError.stack).toContain("bad thing");
    expect(loggedError.stack).toContain("at ");
  });

  it("logs only an allow-list of request headers (never Authorization / Cookie)", () => {
    const { headers } = buildSerializers(false).req(request);

    expect(headers).toEqual({
      host: "localhost",
      connection: "keep-alive",
      "x-request-id": "req-1",
      "user-agent": "vitest",
    });
    expect(JSON.stringify(buildSerializers(true).req(request))).not.toContain(
      "super-secret"
    );
  });

  it("includes the request body only when APP_DEBUG is on", () => {
    expect(buildSerializers(false).req(request)).not.toHaveProperty("body");
    expect(buildSerializers(true).req(request)).toHaveProperty("body", {
      title: "hello",
    });
  });

  it("reduces the response to its status code", () => {
    expect(
      buildSerializers(false).res({ statusCode: 500, headers: { a: "b" } } as {
        statusCode: number;
      })
    ).toEqual({ statusCode: 500 });
  });
});

describe("loggingRedactPaths", () => {
  it("covers credentials and tokens", () => {
    for (const path of [
      "req.headers.authorization",
      "req.body.password",
      "req.body.refreshToken",
      "req.body.token",
    ]) {
      expect(loggingRedactPaths).toContain(path);
    }
  });
});
