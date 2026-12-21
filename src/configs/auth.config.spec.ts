import "reflect-metadata";

import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { validatedConfig } from "~/common/utils/validate-config.js";

import { AuthConfig, authConfig } from "./auth.config.js";

const CONFIG_VALIDATION_FAILED = /Configuration validation failed/u;
const ACCESS = "a".repeat(40);
const REFRESH = "b".repeat(40);
const MUST_DIFFER = /must be different/u;
const PLACEHOLDER_ERROR = /JWT_ACCESS_SECRET.*placeholder/u;
const PUBLISHED_ERROR = /JWT_ACCESS_SECRET.*published/u;
const baseEnv = { JWT_ACCESS_SECRET: ACCESS, JWT_REFRESH_SECRET: REFRESH };

describe("AuthConfig", () => {
  it("applies documented defaults", () => {
    const config = validatedConfig(baseEnv, AuthConfig);
    expect(config.accessTtl).toBe(900);
    expect(config.refreshTtl).toBe(30 * 86_400);
    expect(config.emailVerificationTtl).toBe(86_400);
    expect(config.passwordResetTtl).toBe(3600);
    expect(config.frontendUrl).toBe("http://localhost:3000");
    expect(config.issuer).toBe("nestjs-boilerplate");
  });

  it("requires both secrets", () => {
    expect(() => validatedConfig({}, AuthConfig)).toThrow(
      CONFIG_VALIDATION_FAILED
    );
    expect(() =>
      validatedConfig({ JWT_ACCESS_SECRET: ACCESS }, AuthConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("rejects secrets shorter than 32 characters", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, JWT_ACCESS_SECRET: "short" }, AuthConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("rejects an access TTL outside 1 minute..1 day", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, JWT_ACCESS_TTL: "5" }, AuthConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
    expect(() =>
      validatedConfig({ ...baseEnv, JWT_ACCESS_TTL: "999999" }, AuthConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("strips trailing slashes from FRONTEND_URL and requires a protocol", () => {
    expect(
      validatedConfig(
        { ...baseEnv, FRONTEND_URL: "https://app.example.com//" },
        AuthConfig
      ).frontendUrl
    ).toBe("https://app.example.com");
    expect(() =>
      validatedConfig(
        { ...baseEnv, FRONTEND_URL: "app.example.com" },
        AuthConfig
      )
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });
});

describe("authConfig (registerAs factory)", () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = ACCESS;
    process.env.JWT_REFRESH_SECRET = REFRESH;
    process.env.NODE_ENV = "development";
  });
  afterEach(() => {
    process.env = { ...original };
  });

  it("accepts valid distinct secrets", () => {
    expect((authConfig() as AuthConfig).accessSecret).toBe(ACCESS);
  });

  it("rejects identical access and refresh secrets", () => {
    process.env.JWT_REFRESH_SECRET = ACCESS;
    expect(() => authConfig()).toThrow(MUST_DIFFER);
  });

  it.each(["production", "staging"])(
    "rejects 'change-me' placeholder secrets when NODE_ENV=%s",
    (env) => {
      process.env.NODE_ENV = env;
      process.env.JWT_ACCESS_SECRET =
        "change-me-access-secret-at-least-32-chars";
      expect(() => authConfig()).toThrow(PLACEHOLDER_ERROR);
    }
  );

  it.each(["pCkrH7t2ozJ3R0YlJH6eCnFyiqmgEHm9G1tiwKMWVLcToLJbx1ibD4I/ckLCjrt6"])(
    "rejects the secret once shipped in .env.example in production",
    (secret) => {
      process.env.NODE_ENV = "production";
      process.env.JWT_ACCESS_SECRET = secret;
      expect(() => authConfig()).toThrow(PUBLISHED_ERROR);
    }
  );

  it("tolerates placeholder secrets in development and test", () => {
    process.env.JWT_ACCESS_SECRET = "change-me-access-secret-at-least-32-chars";
    expect(() => authConfig()).not.toThrow();
    process.env.NODE_ENV = "test";
    expect(() => authConfig()).not.toThrow();
  });

  it("accepts real secrets in production", () => {
    process.env.NODE_ENV = "production";
    expect(() => authConfig()).not.toThrow();
  });
});

describe(".env.example", () => {
  // `make setup` copies this file verbatim, so whatever secrets it holds are
  // what a careless deployment ends up using. They must be placeholders that
  // the production guard refuses.
  const example = readFileSync(".env.example", "utf8");

  it.each(["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"])(
    "ships %s as a placeholder the production guard rejects",
    (key) => {
      const value = new RegExp(`^${key}=(\\S+)`, "mu").exec(example)?.[1];
      expect(value).toBeDefined();
      expect(value?.toLowerCase()).toContain("change-me");
    }
  );
});
