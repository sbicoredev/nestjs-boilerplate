import type { SendEmailOptions } from "../../src/core/email/email.service.js";

const TOKEN_PARAM = /[?&]token=([^&]+)/u;

/**
 * Drop-in replacement for `EmailQueue` in e2e tests. Instead of pushing a
 * job to Redis it records what the app tried to send, so a test can read the
 * action URL / one-time token that would have been emailed.
 */
export class FakeEmailQueue {
  readonly sent: SendEmailOptions[] = [];

  enqueue(options: SendEmailOptions): Promise<boolean> {
    this.sent.push(options);
    return Promise.resolve(true);
  }

  clear(): void {
    this.sent.length = 0;
  }

  to(email: string): SendEmailOptions[] {
    return this.sent.filter((message) => message.to === email);
  }

  latest(
    email: string,
    template: SendEmailOptions["template"]
  ): SendEmailOptions | undefined {
    return this.to(email)
      .filter((message) => message.template === template)
      .at(-1);
  }

  /** The raw one-time token from the newest `template` email sent to `email`. */
  tokenFor(email: string, template: SendEmailOptions["template"]): string {
    const message = this.latest(email, template);
    const token = message
      ? TOKEN_PARAM.exec(message.context.actionUrl)?.[1]
      : undefined;
    if (!token) {
      throw new Error(
        `No "${template}" email with a token was sent to ${email}`
      );
    }
    return decodeURIComponent(token);
  }
}
