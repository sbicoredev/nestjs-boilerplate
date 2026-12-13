# Queues (BullMQ)

Code: `src/core/queue/` (connection), `src/core/email/` (the one queue today),
`src/configs/queue.config.ts`. Decision record:
[ADR-0008](./adr/0008-bullmq-email-queue.md).

## What exists

One queue, `email`. `AuthService` calls `EmailQueue.enqueue()` (producer) instead of
sending mail inside the request. The job is stored in Redis and `EmailProcessor`
(consumer) sends it through `EmailService` and the SMTP/SendGrid transport. A failed
send is retried by BullMQ.

```text
request ──> EmailQueue.enqueue() ──> Redis (BullMQ, QUEUE_DB) ──> EmailProcessor ──> EmailService ──> SMTP
```

## Configuration

| Variable               | Default | Meaning                                            |
| ---------------------- | ------- | -------------------------------------------------- |
| `QUEUE_DB`             | `2`     | Redis database index (cache is 0, rate limit is 1) |
| `QUEUE_PREFIX`         | `bull`  | Prefix of every BullMQ key                         |
| `QUEUE_WORKER_ENABLED` | `true`  | Whether this process consumes jobs                 |
| `QUEUE_CONCURRENCY`    | `5`     | Jobs processed in parallel by this process         |

The connection (host, port, credentials) comes from `REDIS_URL`; `QUEUE_DB` selects the
database.

## Retry and retention

`EMAIL_JOB_OPTIONS` (`core/email/email.constants.ts`): 5 attempts, exponential backoff
starting at 5 s (5, 10, 20, 40 s). Completed jobs are kept for 1 hour or 1000 jobs;
failed jobs for 7 days or 5000 jobs, so they can be inspected (RedisInsight shows the
`bull:email:*` keys).

## Fail-open producer

`EmailQueue.enqueue()` waits at most 3 seconds (`ENQUEUE_TIMEOUT_MS`) for Redis to
accept the job. On timeout or error it logs a warning and returns `false`; the request
that already committed its database work still succeeds. Consequence: **while Redis is
down, registration takes about 3 seconds** (measured: 3.08 s) and the verification
email is not sent. See [ADR-0007](./adr/0007-fail-open-redis-dependencies.md).

## Running the worker

By default every API process also runs the worker. To run it as its own deployment, set
`QUEUE_WORKER_ENABLED=false` on the API replicas and start further replicas of the same
image with it `true`. The worker module is registered conditionally
(`ConditionalModule.registerWhen` in `EmailModule`), so a disabled process does not even
create a BullMQ `Worker`. On shutdown `@nestjs/bullmq` closes the worker after in-flight
jobs finish. `QUEUE_CONCURRENCY` is applied in `onApplicationBootstrap`, because the
`@Processor` decorator options are static.

## Adding a queue or a job type

1. Add a name constant and job options next to the owning module (see
   `core/email/email.constants.ts`).
2. `BullModule.registerQueue({ name })` in that module; inject with `@InjectQueue(name)`.
3. Write a `@Processor(name)` class extending `WorkerHost`; throw to fail an attempt.
4. Put the processor in a module you can switch off with `ConditionalModule`, as
   `EmailWorkerModule` does.
5. Keep payloads small and JSON-serialisable, and do not put secrets in them (see below).
6. Give the producer a timeout and decide, explicitly, whether a failure to enqueue may
   fail the request.

## Security

Job payloads are stored in Redis in clear text. The email jobs contain the recipient and
a **one-time-token URL** (verification or password reset) until the job is removed
(completion retention is 1 hour; failed jobs stay 7 days). Treat the queue's Redis as
secret-bearing: private network, authentication, TLS where the network is not trusted,
and no shared access with unrelated tenants.

## Testing

`test/queue.e2e-spec.ts` runs the real producer and worker against Redis with
`MailerService` faked: one test checks that registering results in a mail being handed
to the mailer, another that a failed send is retried with backoff until it succeeds.
Other e2e files replace `EmailQueue` with `FakeEmailQueue` (`test/utils/`), which records
messages so tests can read action URLs and tokens, and run with
`QUEUE_WORKER_ENABLED=false`.
