import "reflect-metadata";

import { describe, expect, it } from "vitest";

import { validatedConfig } from "~/common/utils/validate-config.js";

import { DatabaseConfig } from "./database.config.js";

const CONFIG_VALIDATION_FAILED = /Configuration validation failed/u;

describe("DatabaseConfig", () => {
  const baseEnv = { DB_URL: "postgres://user:pass@localhost:5432/app" };

  it("applies documented defaults when only the required field is set", () => {
    const config = validatedConfig(baseEnv, DatabaseConfig);

    expect(config.enableSSL).toBe(true);
    expect(config.connectTimeout).toBe(10);
    expect(config.maxConnections).toBe(10);
  });

  it("has no default for DB_URL, so it's genuinely required", () => {
    expect(() => validatedConfig({}, DatabaseConfig)).toThrow(
      CONFIG_VALIDATION_FAILED
    );
  });

  it("converts DB_ENABLE_SSL string values into a real boolean", () => {
    const config = validatedConfig(
      { ...baseEnv, DB_ENABLE_SSL: "false" },
      DatabaseConfig
    );
    expect(config.enableSSL).toBe(false);
  });

  it("accepts 0/1/yes/no spellings of the TLS flags", () => {
    const config = validatedConfig(
      { ...baseEnv, DB_ENABLE_SSL: "1", DB_SSL_REJECT_UNAUTHORIZED: "no" },
      DatabaseConfig
    );
    expect(config.enableSSL).toBe(true);
    expect(config.sslRejectUnauthorized).toBe(false);
  });

  it.each(["DB_ENABLE_SSL", "DB_SSL_REJECT_UNAUTHORIZED"])(
    "fails to boot on an unrecognised %s instead of silently turning TLS off",
    (name) => {
      expect(() =>
        validatedConfig({ ...baseEnv, [name]: "flase" }, DatabaseConfig)
      ).toThrow(CONFIG_VALIDATION_FAILED);
    }
  );

  it("rejects DB_CONNECT_TIMEOUT above the allowed maximum", () => {
    expect(() =>
      validatedConfig(
        { ...baseEnv, DB_CONNECT_TIMEOUT: "1000" },
        DatabaseConfig
      )
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("rejects DB_MAX_CONNECTIONS below the allowed minimum", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, DB_MAX_CONNECTIONS: "0" }, DatabaseConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });
});
