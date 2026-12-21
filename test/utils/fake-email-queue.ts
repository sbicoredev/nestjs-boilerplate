import { vi } from "vitest";

import type { EmailQueueCounts } from "../../src/core/email/email.queue.js";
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

  /** Nothing is ever queued, so the health check sees an idle queue. */
  counts(): Promise<EmailQueueCounts> {
    return Promise.resolve({ waiting: 0, active: 0, delayed: 0, failed: 0 });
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

  /**
   * Waits until at least `count` `template` emails were sent to `email`, and
   * returns the newest. For emails the app sends after it has already
   * answered the request (password reset), so the test must not read
   * `sent` straight after the HTTP call.
   */
  async waitFor(
    email: string,
    template: SendEmailOptions["template"],
    count = 1
  ): Promise<SendEmailOptions> {
    await vi.waitFor(
      () => {
        const matching = this.to(email).filter(
          (message) => message.template === template
        );
        if (matching.length < count) {
          throw new Error(
            `Expected ${count} "${template}" email(s) to ${email}, saw ${matching.length}`
          );
        }
      },
      { timeout: 5000, interval: 10 }
    );
    return this.latest(email, template) as SendEmailOptions;
  }

  /** Like `tokenFor`, after waiting for the `count`-th email. */
  async waitForToken(
    email: string,
    template: SendEmailOptions["template"],
    count = 1
  ): Promise<string> {
    await this.waitFor(email, template, count);
    return this.tokenFor(email, template);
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
