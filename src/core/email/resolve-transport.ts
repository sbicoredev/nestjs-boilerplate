import type { Configurations } from "~/configs/configurations.js";

/** The subset of Nodemailer's SMTP options the app sets. */
export interface SmtpTransportOptions {
  /** In milliseconds. */
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
  url: string;
}

/**
 * Builds the Nodemailer transport for MailerModule from EMAIL_PROVIDER.
 *
 * Every transport gets explicit timeouts. Nodemailer's own defaults are a
 * 2 minute connect and a 10 minute socket idle, long enough for an
 * unreachable mail server to tie up every worker slot.
 */
export function resolveTransport(
  emailConfigs: Configurations["email"]
): SmtpTransportOptions {
  const timeouts = {
    connectionTimeout: emailConfigs.connectTimeout * 1000,
    greetingTimeout: emailConfigs.connectTimeout * 1000,
    socketTimeout: emailConfigs.socketTimeout * 1000,
  };

  switch (emailConfigs.provider) {
    case "smtp":
      return { url: emailConfigs.smtpUrl, ...timeouts };
    case "sendgrid":
      // SendGrid via its SMTP relay: no extra SDK dependency needed, this is
      // still "just" an SMTP transport under the hood.
      if (!emailConfigs.sendgridApiKey) {
        throw new Error(
          "EMAIL_PROVIDER=sendgrid requires SENDGRID_API_KEY to be set."
        );
      }
      return {
        url: `smtps://apikey:${encodeURIComponent(emailConfigs.sendgridApiKey)}@smtp.sendgrid.net:465`,
        ...timeouts,
      };
    default:
      // Unreachable while the type is exhaustive; guards a bad cast at runtime.
      throw new Error(
        `Unknown EMAIL_PROVIDER: ${String(emailConfigs.provider satisfies never)}`
      );
  }
}
