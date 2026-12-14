# 1. Typed, validated, per-domain configuration

Date: 2026-01-01

## Status

Accepted

## Context

Every backend reads environment variables. When `process.env.SOME_VAR` is scattered across the code, nothing guarantees at boot that a variable is set, has the right type or is in range. Problems show up at runtime, deep in a request path, far from the missing setting.

We looked at three approaches:

- **Raw `process.env` access.** No validation or types, and errors appear at first use instead of at boot.
- **One flat config class.** Simple to start with, but it couples unrelated settings and makes per-domain tests awkward.
- **Zod or another schema library.** Its type inference is nicer, but `class-validator` and `class-transformer` are already required by NestJS's `ValidationPipe`. Using them for config as well keeps one validation approach for config and for request DTOs.

## Decision

We will define each configuration domain as a `class-validator` class in `src/configs/`, register it with `registerAs()` from `@nestjs/config`, and validate it synchronously at boot. `validatedConfig(process.env, Class)` runs `plainToInstance` and `validateSync`, and throws on any failure.

The domains are `app`, `database`, `redis`, `cache`, `ratelimiter`, `email`, `auth` and `queue`.

`loadEnv()` loads the env file (`.env.test.local` under `NODE_ENV=test`, otherwise `.env`) into `process.env` without overriding variables that are already set. Real environment variables, from containers or CI, therefore always win over the file. `ConfigModule` keeps `skipProcessEnv: true`, so `ConfigService` can't be used to read raw variables, and all access goes through the typed domain objects.

## Consequences

A missing or malformed variable is a clear crash at boot that names the property and the constraint, instead of an `undefined` three services deep. Each domain can be tested on its own.

Adding a setting takes more steps than `process.env.X`: a class field with decorators, an `.env.example` entry and a spec. That friction is deliberate.

Every setting needs a typed field in a config class. Code can't read arbitrary variables through `ConfigService`.

We should revisit this if configuration must come from somewhere other than `process.env`, such as a secrets manager fetched at boot. In that case `loadEnv()` changes, not the per-domain class structure.
