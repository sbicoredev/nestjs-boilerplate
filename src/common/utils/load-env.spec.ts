import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveEnvFilePath } from "./load-env.js";

describe("resolveEnvFilePath", () => {
  it("reads .env.test.local under NODE_ENV=test and .env otherwise", () => {
    const original = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "test";
      expect(resolveEnvFilePath()).toBe(".env.test.local");
      process.env.NODE_ENV = "production";
      expect(resolveEnvFilePath()).toBe(".env");
    } finally {
      process.env.NODE_ENV = original;
    }
  });
});

describe("loadEnv", () => {
  const cwd = process.cwd();
  const originalEnv = { ...process.env };
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "load-env-"));
    process.chdir(dir);
    // loadEnv() is idempotent through module state: start from a fresh module
    vi.resetModules();
  });

  afterEach(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
  });

  it("loads the file, expands variable references and lets real variables win", async () => {
    process.env.NODE_ENV = "production";
    process.env.LOAD_ENV_PRESET = "from-the-real-environment";
    writeFileSync(
      join(dir, ".env"),
      [
        "LOAD_ENV_NAME=boilerplate",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a literal dotenv reference, not a JS template
        "LOAD_ENV_SERVICE=${LOAD_ENV_NAME}-api",
        "LOAD_ENV_PRESET=from-the-file",
      ].join("\n")
    );

    const { loadEnv } = await import("./load-env.js");
    loadEnv();

    expect(process.env.LOAD_ENV_SERVICE).toBe("boilerplate-api");
    expect(process.env.LOAD_ENV_PRESET).toBe("from-the-real-environment");
  });

  it("is a no-op when there is no env file (containers use real variables)", async () => {
    process.env.NODE_ENV = "production";

    const { loadEnv } = await import("./load-env.js");

    expect(() => loadEnv()).not.toThrow();
  });

  it("only reads the file once", async () => {
    process.env.NODE_ENV = "production";
    writeFileSync(join(dir, ".env"), "LOAD_ENV_ONCE=first");
    const { loadEnv } = await import("./load-env.js");
    loadEnv();
    delete process.env.LOAD_ENV_ONCE;

    loadEnv();

    expect(process.env.LOAD_ENV_ONCE).toBeUndefined();
  });
});
