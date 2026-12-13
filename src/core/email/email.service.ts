import { Injectable, Logger } from "@nestjs/common";
import { MailerService } from "@nestjs-modules/mailer";

import { EMAIL_TEMPLATE_MAP } from "~/common/constants/mappings.js";

/**
 * Variables every auth-style template (verify-email, reset-password)
 * requires. The templates render in handlebars *strict mode*, so a missing
 * variable fails the send instead of producing a broken email.
 */
export interface EmailActionContext {
  name: string;
  appName: string;
  /** Link the recipient clicks (already contains its one-time token). */
  actionUrl: string;
  /** Human readable validity, e.g. "24 hours". */
  expiresIn: string;
}

export interface SendEmailOptions {
  to: string;
  subject: string;
  template: keyof typeof EMAIL_TEMPLATE_MAP;
  /** Handlebars template variables (see core/email/templates/*.hbs) */
  context: EmailActionContext;
}

@Injectable()
export class EmailService {
  constructor(
    private readonly mailerService: MailerService,
    private readonly logger: Logger
  ) {}

  /**
   * Sends a templated email *synchronously* via the transport configured in
   * EmailModule (SMTP by default; see EMAIL_PROVIDER in
   * src/configs/email.config.ts).
   *
   * Application code should not call this from a request handler: enqueue
   * through `EmailQueue` instead, so the request doesn't wait on (or fail
   * with) the SMTP server and the send is retried with backoff. This
   * method is what the queue's worker calls.
   */
  async send(options: SendEmailOptions): Promise<void> {
    try {
      await this.mailerService.sendMail({
        to: options.to,
        subject: options.subject,
        template: EMAIL_TEMPLATE_MAP[options.template],
        context: { ...options.context },
      });
    } catch (error) {
      // Deliberately not logging `options.to` here — recipient email
      // addresses aren't in loggingRedactPaths (core/observability/logger)
      // since that list only covers req.body.email on inbound requests,
      // not arbitrary application logs.
      this.logger.error(
        `Failed to send "${options.template}" email: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined
      );
      throw error;
    }
  }
}
