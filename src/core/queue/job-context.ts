import { context } from "@opentelemetry/api";
import type { ClsService } from "nestjs-cls";

import { CORRELATION_ID_KEY } from "../observability/context/correlation-id.propagator.js";
import {
  CLS_CORRELATION_ID,
  CLS_JOB_ID,
} from "../observability/observability.constants.js";

/**
 * Runs a BullMQ job handler in a fresh request-style context, so the logs
 * written while the job runs carry the same `correlation_id` as the HTTP
 * request that enqueued it (plus `job_id`).
 *
 * The correlation id travels in the job's telemetry metadata: bullmq-otel
 * injects the active context with the global propagator on `queue.add()` and
 * extracts it around the processor, where CorrelationIdPropagator turns it
 * back into an OTel context value. `trace_id` needs nothing here: the active
 * span is already the job's consumer span, a child of the enqueuing request.
 *
 * Call it from `process()`:
 * `return runInJobContext(this.cls, job, () => this.handle(job))`.
 */
export function runInJobContext<T>(
  cls: ClsService,
  job: { id?: string | undefined; queueName: string },
  handler: () => Promise<T>
): Promise<T> {
  const fromProducer = context.active().getValue(CORRELATION_ID_KEY);
  const jobId = `${job.queueName}:${job.id ?? "unknown"}`;
  // A job without a producer context (cron, manual add) starts a new
  // transaction identified by the job itself.
  const correlationId =
    typeof fromProducer === "string" ? fromProducer : `job-${jobId}`;

  return cls.run(async () => {
    cls.set(CLS_CORRELATION_ID, correlationId);
    cls.set(CLS_JOB_ID, jobId);
    return await handler();
  });
}
