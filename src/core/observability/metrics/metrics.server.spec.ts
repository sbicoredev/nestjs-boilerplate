import "reflect-metadata";

import { createServer as createNetServer, type Server } from "node:net";

import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MetricsServer } from "./metrics.server.js";

// The real module starts the OpenTelemetry SDK as an import side effect.
const otel = vi.hoisted(() => ({
  exporter: undefined as
    | { getMetricsRequestHandler: (req: unknown, res: unknown) => void }
    | undefined,
}));
vi.mock("../opentelemetry.js", () => ({
  get prometheusExporter() {
    return otel.exporter;
  },
}));

const exporter = () => ({
  getMetricsRequestHandler: (_req: unknown, res: unknown) => {
    (res as import("node:http").ServerResponse)
      .writeHead(200, { "content-type": "text/plain" })
      .end("# HELP up\n");
  },
});

/** A port nothing is listening on right now. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

describe("MetricsServer", () => {
  let port: number;
  let baseConfig: ConstructorParameters<typeof MetricsServer>[0];
  let server: MetricsServer | undefined;
  let log: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  const start = async (overrides: Partial<typeof baseConfig> = {}) => {
    server = new MetricsServer({ ...baseConfig, ...overrides });
    await server.onApplicationBootstrap();
    return server;
  };

  beforeEach(async () => {
    port = await freePort();
    baseConfig = {
      metricsEnabled: true,
      metricsHost: "127.0.0.1",
      metricsPort: port,
      metricsPath: "/metrics",
      metricsAuthToken: undefined,
    } as typeof baseConfig;
    otel.exporter = exporter();
    log = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    error = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await server?.onApplicationShutdown();
    server = undefined;
    vi.restoreAllMocks();
  });

  const get = (path = "/metrics", headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, { headers });

  it("serves the exporter's output on the configured path", async () => {
    await start();

    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("# HELP up\n");
  });

  it("answers anything else on that port with 404", async () => {
    await start();

    expect((await get("/")).status).toBe(404);
    expect((await get("/api/todos")).status).toBe(404);
  });

  it("requires the bearer token when one is configured", async () => {
    await start({ metricsAuthToken: "s3cret" });

    expect((await get()).status).toBe(401);
    expect(
      (await get("/metrics", { authorization: "Bearer nope" })).status
    ).toBe(401);
    expect(
      (await get("/metrics", { authorization: "Bearer s3cret" })).status
    ).toBe(200);
  });

  it("does not listen when metrics are disabled", async () => {
    await start({ metricsEnabled: false });

    await expect(get()).rejects.toThrow();
    expect(log).not.toHaveBeenCalled();
  });

  it("does not listen when the OpenTelemetry SDK is not running", async () => {
    otel.exporter = undefined;
    await start();

    await expect(get()).rejects.toThrow();
  });

  it("stops listening on shutdown, and shutting down twice is harmless", async () => {
    const running = await start();
    expect((await get()).status).toBe(200);

    await running.onApplicationShutdown();
    await running.onApplicationShutdown();

    await expect(get()).rejects.toThrow();
  });

  it("shutdown does nothing when it never started", async () => {
    const idle = await start({ metricsEnabled: false });

    await expect(idle.onApplicationShutdown()).resolves.toBeUndefined();
  });

  it("logs and carries on, instead of failing the app, when the port is taken", async () => {
    const occupant: Server = createNetServer();
    await new Promise<void>((resolve) =>
      occupant.listen(port, "127.0.0.1", resolve)
    );
    try {
      await expect(start()).resolves.toBeDefined();

      expect(error).toHaveBeenCalledWith(
        expect.stringContaining(`127.0.0.1:${port}`)
      );
      await expect(server?.onApplicationShutdown()).resolves.toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => occupant.close(() => resolve()));
    }
  });

  describe("exposure warning", () => {
    it("warns when it is reachable off-host without a token", async () => {
      await start({ metricsHost: "0.0.0.0" });

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("reachable without authentication")
      );
    });

    it.each([
      ["a token is set", { metricsHost: "0.0.0.0", metricsAuthToken: "t" }],
      ["it is bound to loopback", { metricsHost: "127.0.0.1" }],
    ])("stays quiet when %s", async (_label, overrides) => {
      await start(overrides);

      expect(warn).not.toHaveBeenCalled();
    });

    it("mentions the token in the startup line when one is required", async () => {
      await start({ metricsAuthToken: "t" });

      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("bearer token required")
      );
    });
  });
});
