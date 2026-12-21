import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import type { Queue } from "bullmq";

import {
  EMAIL_JOB_OPTIONS,
  EMAIL_QUEUE,
  ENQUEUE_TIMEOUT_MS,
  SEND_EMAIL_JOB,
} from "./email.constants.js";
import type { SendEmailOptions } from "./email.service.js";

export type EmailQueueCounts = {
  active: number;
  delayed: number;
  failed: number;
  waiting: number;
};

/**
 * Producer side of the email queue. Request handlers call this instead of
 * `EmailService.send`: the job is persisted in Redis and a worker sends it,
 * retrying with exponential backoff.
 *
 * Enqueueing is **best-effort and fail-open**: if Redis does not accept the
 * job quickly the failure is logged and `false` is returned, so a queue
 * outage never fails (or hangs) the request that already committed its
 * database work. Callers that must know (none today) can inspect the
 * boolean.
 */
@Injectable()
export class EmailQueue {
  private readonly logger = new Logger(EmailQueue.name);

  constructor(@InjectQueue(EMAIL_QUEUE) private readonly queue: Queue) {}

  async enqueue(options: SendEmailOptions): Promise<boolean> {
    try {
      await this.withTimeout(
        this.queue.add(SEND_EMAIL_JOB, options, EMAIL_JOB_OPTIONS),
        ENQUEUE_TIMEOUT_MS
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `Could not enqueue "${options.template}" email: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return false;
    }
  }

  /**
   * Jobs per state, read over the queue's own Redis connection. Used by the
   * health check, which wants to know both that the connection works and how
   * big the backlog is. Rejects if Redis doesn't answer within `timeoutMs`.
   */
  async counts(timeoutMs: number): Promise<EmailQueueCounts> {
    const counts = await this.withTimeout(
      this.queue.getJobCounts("waiting", "active", "delayed", "failed"),
      timeoutMs
    );
    return {
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      delayed: counts.delayed ?? 0,
      failed: counts.failed ?? 0,
    };
  }

  /** Rejects if `work` hasn't settled in time, so a Redis outage can't hang the caller. */
  private async withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`timed out after ${ms}ms`)),
            ms
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
