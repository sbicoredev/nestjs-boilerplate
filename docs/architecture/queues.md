# Queues

Background work runs on BullMQ, using the same Redis as the cache and rate limiter. Today there is one queue, `email`. Code lives in `src/core/queue/` (the connection), `src/core/email/` (the queue itself) and `src/configs/queue.config.ts`. The decision record is [ADR 8](../adr/0008-bullmq-email-queue.md).

## How an email gets sent

`AuthService` calls `EmailQueue.enqueue()` instead of sending mail inside the request. The job is stored in Redis. `EmailProcessor` picks it up and sends it through `EmailService` and the SMTP or SendGrid transport. BullMQ retries a failed send.

```mermaid
sequenceDiagram
    participant R as Request handler
    participant Q as EmailQueue (producer)
    participant X as Redis (BullMQ, QUEUE_DB)
    participant W as EmailProcessor (worker)
    participant S as EmailService
    participant M as SMTP server

    R->>Q: enqueue(job)
    Q->>X: add job (3 s timeout)
    X-->>Q: accepted
    Q-->>R: true
    R-->>R: respond to the client
    W->>X: take next job
    W->>S: send(job)
    S->>M: deliver
    alt delivery fails
        S-->>W: throws
        W->>X: retry later (exponential backoff)
    end
```

## Configuration

| Variable               | Default | Meaning                                                |
| ---------------------- | ------- | ------------------------------------------------------ |
| `QUEUE_DB`             | `2`     | Redis database index (the cache uses 0, the limiter 1) |
| `QUEUE_PREFIX`         | `bull`  | Prefix for every BullMQ key                            |
| `QUEUE_WORKER_ENABLED` | `true`  | Whether this process consumes jobs                     |
| `QUEUE_CONCURRENCY`    | `5`     | Jobs this process handles in parallel                  |

Host, port and credentials come from `REDIS_URL`. `QUEUE_DB` picks the database.

## Retries and retention

`EMAIL_JOB_OPTIONS` in `src/core/email/email.constants.ts`:

- 5 attempts, with exponential backoff starting at 5 seconds (5, 10, 20 and 40 seconds between attempts).
- Completed jobs are kept for 1 hour or 1000 jobs.
- Failed jobs are kept for 7 days or 5000 jobs, so you can inspect them. RedisInsight shows them under `bull:email:*`.

## The producer fails open

`EmailQueue.enqueue()` waits at most 3 seconds (`ENQUEUE_TIMEOUT_MS`) for Redis to accept the job. On a timeout or error it logs a warning and returns `false`. The request, which has already committed its database work, still succeeds.

So while Redis is down, registration takes about 3 seconds longer and the verification email is not sent. See [ADR 7](../adr/0007-fail-open-redis-dependencies.md).

## Running the worker

By default, every API process also runs the worker. To run it as its own deployment:

1. Set `QUEUE_WORKER_ENABLED=false` on the API replicas.
2. Start more replicas of the same image with it set to `true`.

The worker module is registered with `ConditionalModule.registerWhen` in `EmailModule`, so a disabled process doesn't create a BullMQ `Worker` at all. On shutdown, `@nestjs/bullmq` closes the worker after in-flight jobs finish. `QUEUE_CONCURRENCY` is applied in `onApplicationBootstrap`, because the `@Processor` decorator's options are static.

Worker replicas still serve HTTP, which the probes need. Don't give them a public route.

## Adding a queue or a job type

1. Add a name constant and job options next to the owning module. `src/core/email/email.constants.ts` is the example.
2. Call `BullModule.registerQueue({ name })` in that module and inject it with `@InjectQueue(name)`.
3. Write a `@Processor(name)` class that extends `WorkerHost`. Throw to fail an attempt.
4. Put the processor in a module you can switch off with `ConditionalModule`, as `EmailWorkerModule` does.
5. Keep payloads small and JSON-serialisable, and keep secrets out of them (see below).
6. Give the producer a timeout, and decide explicitly whether failing to enqueue may fail the request.

## Security

Job payloads sit in Redis in clear text. The email jobs hold the recipient and a one-time-token URL (verification or password reset) until the job is removed: 1 hour after completion, 7 days after failure.

Treat the queue's Redis as a place that holds secrets. Keep it on a private network, require authentication, use TLS where the network isn't trusted, and don't share it with unrelated tenants.

## Testing

`test/queue.e2e-spec.ts` runs the real producer and worker against Redis with `MailerService` faked. One test checks that registering hands a message to the mailer. Another checks that a failed send is retried with backoff until it succeeds.

The other e2e files replace `EmailQueue` with `FakeEmailQueue` (in `test/utils/`), which records messages so tests can read action URLs and tokens. They run with `QUEUE_WORKER_ENABLED=false`.
