# 8. Send email through a BullMQ queue

Date: 2026-12-12

## Status

Accepted

## Context

Verification and password-reset emails used to be sent inside the request. A slow SMTP server slowed the response, an SMTP error failed an otherwise successful registration, and nothing retried. `EmailService`'s own comments already said to put a queue in front of it.

We looked at:

- **Sending synchronously.** The status quo, rejected for the reasons above.
- **Fire and forget in the process** (`void send()`). No persistence and no retry, so jobs are lost on a crash or deploy.
- **A database outbox.** No job loss when Redis is down, but it needs a poller and more code. A good next step if email must be reliable.
- **A hosted queue such as SQS.** More infrastructure than a starter should require.

## Decision

We will use BullMQ on the existing Redis, with its own database index (`QUEUE_DB`).

Request code calls `EmailQueue.enqueue()`, and `EmailProcessor` sends through `EmailService`. Jobs retry 5 times with exponential backoff from a 5 second base, and have bounded retention.

The worker is a separate module, registered with `ConditionalModule` on `QUEUE_WORKER_ENABLED`, so it can run inside the API process (the default) or as its own deployment. Enqueueing fails open with a 3 second timeout ([ADR 7](0007-fail-open-redis-dependencies.md)). See [Queues](../architecture/queues.md).

## Consequences

Requests are faster and more resilient. Retries are automatic, and failed jobs are visible in Redis.

Delivery is at least once. If a crash happens between "sent" and "acknowledged", a retry can send a duplicate.

Job payloads contain one-time-token URLs in plain text in Redis until the job is removed. The Redis instance must be private and authenticated.

If Redis is down when the email is enqueued, the email is dropped and logged, and the user has to try again.

There is one more moving part: a worker to run, scale and monitor.

We should revisit this if several job types appear, which would suggest a queue-specific module per type and maybe a dashboard, or if losing email during a Redis outage becomes unacceptable, which would call for an outbox.
