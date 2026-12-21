// biome-ignore-all lint/performance/useTopLevelRegex: explain

import { describe, expect, it } from "vitest";

import type { Configurations } from "~/configs/configurations.js";

import { resolveTransport } from "./resolve-transport.js";

function baseEmailConfig(
  overrides: Partial<Configurations["email"]> = {}
): Configurations["email"] {
  return {
    provider: "smtp",
    fromAddress: "dev@example.com",
    fromName: "Test",
    smtpUrl: "smtp://localhost:1025",
    connectTimeout: 10,
    socketTimeout: 30,
    ...overrides,
  } as Configurations["email"];
}

describe("resolveTransport", () => {
  it("uses the configured SMTP URL for provider=smtp", () => {
    const emailConfigs = baseEmailConfig({
      provider: "smtp",
      smtpUrl: "smtp://example:1025",
    });
    expect(resolveTransport(emailConfigs).url).toBe("smtp://example:1025");
  });

  it("applies the configured timeouts, in milliseconds", () => {
    const transport = resolveTransport(
      baseEmailConfig({ connectTimeout: 7, socketTimeout: 45 })
    );
    expect(transport).toMatchObject({
      connectionTimeout: 7000,
      greetingTimeout: 7000,
      socketTimeout: 45_000,
    });
  });

  it("builds a SendGrid SMTP-relay URL for provider=sendgrid", () => {
    const emailConfiguration = baseEmailConfig({
      provider: "sendgrid",
      sendgridApiKey: "SG.abc123",
    });
    expect(resolveTransport(emailConfiguration)).toMatchObject({
      url: "smtps://apikey:SG.abc123@smtp.sendgrid.net:465",
      connectionTimeout: 10_000,
    });
  });

  it("URL-encodes special characters in the SendGrid API key", () => {
    const emailConfiguration = baseEmailConfig({
      provider: "sendgrid",
      sendgridApiKey: "a/b+c=d",
    });
    expect(resolveTransport(emailConfiguration).url).toBe(
      "smtps://apikey:a%2Fb%2Bc%3Dd@smtp.sendgrid.net:465"
    );
  });

  it("throws for provider=sendgrid with no API key configured", () => {
    const emailConfiguration = baseEmailConfig({
      provider: "sendgrid",
      sendgridApiKey: undefined,
    });
    expect(() => resolveTransport(emailConfiguration)).toThrow(
      /SENDGRID_API_KEY/u
    );
  });

  it("throws for an unknown provider", () => {
    const emailConfiguration = baseEmailConfig({
      provider: "ses" as unknown as Configurations["email"]["provider"],
    });
    expect(() => resolveTransport(emailConfiguration)).toThrow(
      /Unknown EMAIL_PROVIDER/u
    );
  });
});
