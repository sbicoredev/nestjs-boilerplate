export const EMAIL_QUEUE = "email";
export const SEND_EMAIL_JOB = "send";

/** Retry/retention policy for every job on the email queue. */
export const EMAIL_JOB_OPTIONS = {
  attempts: 5,
  // 5s, 10s, 20s, 40s between attempts
  backoff: { type: "exponential" as const, delay: 5000 },
  // Bounded retention: finished jobs are kept briefly for debugging, never
  // forever. (Failed jobs are kept longer so they can be inspected/retried.)
  removeOnComplete: { age: 60 * 60, count: 1000 },
  removeOnFail: { age: 7 * 24 * 60 * 60, count: 5000 },
};

/** How long the API waits for Redis to accept a job before giving up. */
export const ENQUEUE_TIMEOUT_MS = 3000;
