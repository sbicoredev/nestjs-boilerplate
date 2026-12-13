# ADR 0001: Typed, validated, per-domain configuration classes

- **Status**: Accepted
- **Date**: 2026-01-01 (retroactively documented from existing code)

## Context

Every backend needs to read environment variables. Left unchecked, this
usually means `process.env.SOME_VAR` scattered across the codebase, with
no compile-time or boot-time guarantee it's set, correctly typed, or
within a sane range — problems surface at runtime, often deep in a
request path, far from the actual missing config.

## Decision

Every configuration domain (`app`, `database`, `redis`, `cache`,
`ratelimiter`, `email`) is a `class-validator`-decorated class in
`src/configs/`, registered via `@nestjs/config`'s `registerAs()`, and
validated synchronously at boot (`validatedConfig(process.env, ...)` —
`plainToInstance` + `validateSync`, throwing on any failure). The domains are `app`,
`database`, `redis`, `cache`, `ratelimiter`, `email`, `auth` and `queue`. The env file
(`.env.test.local` under `NODE_ENV=test`, else `.env`) is loaded into `process.env` by
`loadEnv()` **without overriding variables that are already set**, so real environment
variables (containers, CI) always win over the file. `ConfigModule` itself keeps
`skipProcessEnv: true`, which only stops `ConfigService.get("RAW_KEY")` from exposing raw
variables: all access goes through the typed domain objects.

## Alternatives considered

- **Raw `process.env` access** — no validation, no types, errors surface
  at first use rather than at boot. Rejected as the status quo this
  decision moves away from.
- **A single flat config object/class** — simpler to write initially, but
  couples unrelated domains (a Redis field change touching the same file
  as an email field change) and makes per-domain testing (see
  `database.config.spec.ts`) awkward.
- **Zod or another schema library instead of `class-validator`** —
  arguably nicer inference, but `class-validator`/`class-transformer` are
  already required by NestJS's own `ValidationPipe` conventions, so this
  keeps one validation approach for both env config and request DTOs
  rather than two.

## Consequences

- **Easier**: a missing/malformed env var is a clear, boot-time crash
  with the exact property and constraint named — not a silent `undefined`
  three services deep. Each domain is independently testable.
- **Harder**: adding a config value is a few more steps than
  `process.env.X` (class field + decorators + `.env.example` entry +
  spec) — deliberate friction in exchange for the above guarantee.
- **Forecloses**: reading raw variables through `ConfigService`; every setting needs a
  typed field in a config class.

## Revisit when

If config must come from somewhere other than `process.env` (for example a secrets
manager fetched at boot) — then the loader (`loadEnv()`), not the per-domain class
structure, is what changes.
