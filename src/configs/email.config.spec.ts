import "reflect-metadata";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { validatedConfig } from "~/common/utils/validate-config.js";

import { EmailConfig, emailConfig } from "./email.config.js";

const CONFIG_VALIDATION_FAILED = /Configuration validation failed/u;
const SMTP_URL_REQUIRED = /SMTP_URL is required/u;
const EMAIL_ENV_KEY = /^(NODE_ENV|EMAIL_|SMTP_|SENDGRID_)/u;

describe("EmailConfig", () => {
  const baseEnv = {
    EMAIL_FROM_ADDRESS: "noreply@example.com",
    EMAIL_FROM_NAME: "Example App",
  };

  it("applies documented defaults when only the required fields are set", () => {
    const config = validatedConfig(baseEnv, EmailConfig);

    expect(config.provider).toBe("smtp");
    expect(config.smtpUrl).toBe("smtp://localhost:1025");
    expect(config.connectTimeout).toBe(10);
    expect(config.socketTimeout).toBe(30);
    expect(config.sendgridApiKey).toBeUndefined();
  });

  it("has no default for EMAIL_FROM_ADDRESS, so it's genuinely required", () => {
    expect(() =>
      validatedConfig({ EMAIL_FROM_NAME: "Example App" }, EmailConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("has no default for EMAIL_FROM_NAME, so it's genuinely required", () => {
    expect(() =>
      validatedConfig(
        { EMAIL_FROM_ADDRESS: "noreply@example.com" },
        EmailConfig
      )
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("only accepts a known EMAIL_PROVIDER value", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, EMAIL_PROVIDER: "mailgun" }, EmailConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("accepts provider=smtp without a SendGrid key", () => {
    for (const provider of ["smtp"]) {
      const config = validatedConfig(
        { ...baseEnv, EMAIL_PROVIDER: provider },
        EmailConfig
      );
      expect(config.provider).toBe(provider);
    }
  });

  it("rejects provider=ses, which was never implemented", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, EMAIL_PROVIDER: "ses" }, EmailConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("accepts provider=sendgrid when SENDGRID_API_KEY is also set", () => {
    const config = validatedConfig(
      {
        ...baseEnv,
        EMAIL_PROVIDER: "sendgrid",
        SENDGRID_API_KEY: "SG.test-key",
      },
      EmailConfig
    );
    expect(config.provider).toBe("sendgrid");
    expect(config.sendgridApiKey).toBe("SG.test-key");
  });

  it("rejects provider=sendgrid with no SENDGRID_API_KEY (previously silently accepted and silently ignored)", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, EMAIL_PROVIDER: "sendgrid" }, EmailConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("accepts a custom SMTP_URL", () => {
    const config = validatedConfig(
      { ...baseEnv, SMTP_URL: "smtp://mailhost:587" },
      EmailConfig
    );
    expect(config.smtpUrl).toBe("smtp://mailhost:587");
  });

  it("rejects SMTP_CONNECT_TIMEOUT above the allowed maximum", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, SMTP_CONNECT_TIMEOUT: "1000" }, EmailConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("rejects SMTP_SOCKET_TIMEOUT outside 1..600 seconds", () => {
    for (const value of ["0", "601"]) {
      expect(() =>
        validatedConfig({ ...baseEnv, SMTP_SOCKET_TIMEOUT: value }, EmailConfig)
      ).toThrow(CONFIG_VALIDATION_FAILED);
    }
  });

  // EmailModule now does branch on `provider` (see
  // src/core/email/resolve-transport.ts + resolve-transport.spec.ts) —
  // this file only tests the config shape/validation, not transport
  // selection.
});

describe("emailConfig in strict environments", () => {
  const original = { ...process.env };

  beforeEach(() => {
    for (const key of Object.keys(process.env)) {
      if (EMAIL_ENV_KEY.test(key)) {
        delete process.env[key];
      }
    }
    process.env.EMAIL_FROM_ADDRESS = "noreply@example.com";
    process.env.EMAIL_FROM_NAME = "Example App";
  });

  afterEach(() => {
    process.env = { ...original };
  });

  it.each(["production", "staging"])(
    "refuses the localhost SMTP_URL default in %s",
    (env) => {
      process.env.NODE_ENV = env;
      expect(() => emailConfig()).toThrow(SMTP_URL_REQUIRED);
    }
  );

  it("keeps the localhost default in development", () => {
    process.env.NODE_ENV = "development";
    expect((emailConfig() as EmailConfig).smtpUrl).toBe(
      "smtp://localhost:1025"
    );
  });

  it("accepts an explicit SMTP_URL in production", () => {
    process.env.NODE_ENV = "production";
    process.env.SMTP_URL = "smtps://user:pw@mail.example.com:465";
    expect((emailConfig() as EmailConfig).smtpUrl).toBe(
      "smtps://user:pw@mail.example.com:465"
    );
  });

  it("does not require SMTP_URL when sending through SendGrid", () => {
    process.env.NODE_ENV = "production";
    process.env.EMAIL_PROVIDER = "sendgrid";
    process.env.SENDGRID_API_KEY = "SG.abc";
    expect(() => emailConfig()).not.toThrow();
  });
});
