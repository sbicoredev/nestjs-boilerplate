# ADR 0008: Send email through a BullMQ queue

- **Status**: Accepted
- **Date**: 2026-12-12

## Context

Verification and password-reset mails were sent inside the request: slow SMTP slowed the
response, an SMTP error failed an otherwise successful registration, and nothing retried.
`EmailService`'s own docs already said to "put a queue in front of it".

## Decision

BullMQ on the existing Redis (own database index, `QUEUE_DB`). Request code calls
`EmailQueue.enqueue()`; `EmailProcessor` sends via `EmailService`. Jobs retry 5 times with
exponential backoff (5 s base) and have bounded retention. The worker is a separate module
registered with `ConditionalModule` on `QUEUE_WORKER_ENABLED`, so it can run in the API
process (default) or as its own deployment. Enqueueing is fail-open with a 3 s timeout
([ADR-0007](./0007-fail-open-redis-dependencies.md)). See [Queues](../queues.md).

## Alternatives considered

- **Send synchronously** - the status quo, rejected for the reasons above.
- **Fire and forget in-process** (`void send()`) - no persistence, no retry, lost on crash
  or deploy.
- **A database outbox** - no job loss when Redis is down, but needs a poller and more
  code; a good next step if email must be reliable.
- **A hosted queue (SQS, etc.)** - more infrastructure than a starter should require.

## Consequences

- Faster, more resilient requests; retries and visibility of failed jobs in Redis.
- Delivery is at least once: a retry after a crash between "sent" and "acknowledged" can
  send a duplicate.
- **Job payloads contain one-time-token URLs** in plain text in Redis until removed; the
  Redis instance must be private and authenticated.
- If Redis is down at enqueue time the email is dropped (logged); the user must retry.
- One more moving part: a worker to run, scale and monitor.

## Revisit when

Several job types appear (add a queue-specific module per type, consider a dashboard), or
email loss during Redis outages is unacceptable (outbox).
