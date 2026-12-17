# Architecture decision records

An ADR records one significant decision: what the situation was, what we chose, and what follows from it. We use the format Michael Nygard described in [Documenting Architecture Decisions](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions): title, status, context, decision and consequences.

Write an ADR when a decision is hard to reverse and future contributors would otherwise argue about it again, such as a new dependency or a structural pattern. Don't write one for every existing choice.

## Add an ADR

1. Copy [`0000-template.md`](0000-template.md) to `NNNN-short-title.md`, using the next number.
2. Fill in the sections. Keep it short, and name the options you rejected inside Context.
3. Add it to the table below.
4. To replace an earlier decision, write a new ADR, and change the old one's status to `Superseded by ADR NNNN`. Don't edit its content.

## Index

| ADR                                                              | Decision                                            | Status   |
| ---------------------------------------------------------------- | --------------------------------------------------- | -------- |
| [1](0001-typed-validated-config-per-domain.md)                   | Typed, validated, per-domain configuration          | Accepted |
| [2](0002-two-tier-cache.md)                                      | Two-tier cache (memory and Redis)                   | Accepted |
| [3](0003-opentelemetry-first-observability-contract.md)          | One observability contract: ids, OTel, metrics port | Accepted |
| [4](0004-separate-liveness-and-readiness-probes.md)              | Separate liveness, readiness and health endpoints   | Accepted |
| [5](0005-typescript-7-and-6-side-by-side.md)                     | TypeScript 7 for type-checking, 6 for the Nest CLI  | Accepted |
| [6](0006-stateless-access-tokens-and-database-refresh-tokens.md) | Stateless access tokens, database refresh tokens    | Accepted |
| [7](0007-fail-open-redis-dependencies.md)                        | Redis-backed helpers fail open                      | Accepted |
| [8](0008-bullmq-email-queue.md)                                  | Email through a BullMQ queue                        | Accepted |
| [9](0009-opt-in-http-cache.md)                                   | HTTP response caching is opt-in                     | Accepted |
| [10](0010-aspire-dashboard-locally-collector-in-production.md)   | Aspire Dashboard locally, Collector in production   | Accepted |
