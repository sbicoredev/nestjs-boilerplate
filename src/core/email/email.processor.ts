import { OnWorkerEvent, Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";
import type { Job } from "bullmq";
import { ClsService } from "nestjs-cls";

import { queueConfig } from "~/configs/queue.config.js";

import { runInJobContext } from "../queue/job-context.js";
import { EMAIL_QUEUE } from "./email.constants.js";
import { EmailService, type SendEmailOptions } from "./email.service.js";

/**
 * Consumer side of the email queue: sends each job through EmailService.
 * A thrown error fails the attempt and BullMQ retries it per
 * EMAIL_JOB_OPTIONS. The worker is closed by @nestjs/bullmq when the app
 * shuts down (in-flight jobs finish first).
 *
 * Only registered when QUEUE_WORKER_ENABLED is true (see EmailModule).
 */
@Processor(EMAIL_QUEUE)
export class EmailProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(EmailProcessor.name);

  constructor(
    private readonly emailService: EmailService,
    private readonly cls: ClsService,
    @Inject(queueConfig.KEY)
    private readonly queueConfigs: ConfigType<typeof queueConfig>
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // The decorator's options are static; concurrency comes from config.
    this.worker.concurrency = this.queueConfigs.concurrency;
  }

  process(job: Job<SendEmailOptions>): Promise<void> {
    // Logs written while sending carry the correlation id of the request
    // that enqueued the job, and the job id.
    return runInJobContext(this.cls, job, () =>
      this.emailService.send(job.data)
    );
  }

  @OnWorkerEvent("failed")
  onFailed(job: Job | undefined, error: Error): void {
    const attempts = job?.opts.attempts ?? 1;
    const willRetry = (job?.attemptsMade ?? 0) < attempts;
    this.logger.warn(
      `Email job ${job?.id} failed (attempt ${job?.attemptsMade}/${attempts}${
        willRetry ? ", will retry" : ", giving up"
      }): ${error.message}`
    );
  }
}
