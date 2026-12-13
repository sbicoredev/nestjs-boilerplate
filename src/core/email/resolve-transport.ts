// biome-ignore-all lint/suspicious/noUnnecessaryConditions: explain

import type { Configurations } from "~/common/types.js";

/**
 * Resolves the Nodemailer transport string for MailerModule based on
 * EMAIL_PROVIDER. Pulled out of email.module.ts's useFactory so this
 * branching logic (previously entirely unused — EmailConfig.provider was
 * parsed and validated but never read anywhere) is unit-testable on its
 * own.
 */
export function resolveTransport(
  emailConfigs: Configurations["email"]
): string {
  switch (emailConfigs.provider) {
    case "smtp":
      return emailConfigs.smtpUrl;
    case "sendgrid":
      // SendGrid via its SMTP relay — no extra SDK dependency needed,
      // this is still "just" an SMTP transport under the hood.
      if (!emailConfigs.sendgridApiKey) {
        throw new Error(
          "EMAIL_PROVIDER=sendgrid requires SENDGRID_API_KEY to be set."
        );
      }
      return `smtps://apikey:${encodeURIComponent(emailConfigs.sendgridApiKey)}@smtp.sendgrid.net:465`;
    default:
      throw new Error(`Unknown EMAIL_PROVIDER: ${emailConfigs.provider}`);
  }
}
