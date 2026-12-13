# Security

This document describes the security defaults this boilerplate ships with and what you
must configure per environment. Authentication is described in
[`docs/authentication.md`](docs/authentication.md), including its trade-offs.

## Reporting a vulnerability

If you find a vulnerability in this boilerplate itself, please open a private report (for
example GitHub's "Report a vulnerability" flow) rather than a public issue.

## Authentication and authorization

- Every route requires a valid access token unless it is marked `@Public()`; roles are
  enforced with `@Roles()`.
- Access tokens are short-lived (`JWT_ACCESS_TTL`, 15 minutes by default) and stateless:
  they **cannot be revoked**, so a deleted user, a changed role or a logout stays effective
  on already-issued access tokens until they expire. Refresh tokens are signed with a
  different secret, stored hashed, rotated on every use, and a replayed one revokes the
  whole session.
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` must be 32+ characters and different. Values
  containing `change-me` (the development placeholders) are refused when `NODE_ENV` is
  `production` or `staging`. Generate real ones with `make gen-secrets`, and rotate them
  through your secret manager (rotating invalidates every issued token).
- Passwords are hashed with scrypt (`node:crypto`), never stored or logged in clear. Login
  does the same work for unknown accounts, and returns the same 401 for a wrong password.
- Credential endpoints are limited to 10 requests per minute per IP and route.
- Known trade-offs: `POST /auth/register` answers 409 for an existing email (account
  enumeration, mitigated by the throttle); the `refresh_tokens` and `one_time_tokens`
  tables need a periodic purge; email verification is recorded but not enforced at login.

## Trusted proxy (`APP_TRUST_PROXY`)

`app.set('trust proxy', ...)` in `configureApp()` (`src/app.setup.ts`) is driven entirely
by `APP_TRUST_PROXY`; it is never hardcoded to `true`. Setting it to `true` blindly would
make Express trust `X-Forwarded-For` from _any_ client, letting a caller spoof its source IP
and defeat IP-based rate limiting.

- Behind a single reverse proxy or load balancer you control: its IP, or `loopback` for a
  proxy on the same host. In Docker's bridge network `uniquelocal` covers the private
  ranges (what `.env.docker` uses).
- Not behind a proxy: `false`.
- Multiple hops: a comma-separated list, evaluated in order.

## CORS (`APP_CORS_ORIGINS`)

Closed by default (`false`) unless configured. Set a comma-separated allow-list of exact
origins for production; the `127.0.0.1` twin of a `localhost` origin is added automatically,
no other variants are. Avoid `*`: the app sends `credentials: true`, and `*` with
credentials is rejected by browsers.

## Database TLS (`DB_ENABLE_SSL`, `DB_SSL_REJECT_UNAUTHORIZED`)

`DB_ENABLE_SSL` defaults to `true`; set it to `false` only for local databases that do not
terminate TLS (`.env.example` does, for the Compose Postgres). If your provider's
certificate does not chain to a public CA, set `DB_SSL_REJECT_UNAUTHORIZED=false` rather than
disabling SSL: you keep encryption in transit, without chain verification.

## Rate limiting

Global throttling via `@nestjs/throttler` on its own Redis connection (`RATE_LIMIT_DB`),
100 requests per 60 s per IP and route by default, stricter on auth routes. It **fails
open** when Redis is unreachable (`RATE_LIMIT_FAIL_OPEN=true`, the default): requests are
let through and a warning is logged, so brute-force protection on login is off during a
Redis outage. Set `RATE_LIMIT_FAIL_OPEN=false` to fail closed (500s) instead. Health
probes are never throttled.

## Redis and the queue

Cache entries, rate-limit counters and BullMQ jobs live in Redis. Queued email jobs contain
**one-time-token links** (verification, password reset) in clear text until removed, so
Redis must not be reachable from untrusted networks: use a private network, authentication
and TLS where appropriate. Compose publishes Valkey on `127.0.0.1` only.

## Secrets

No secrets are committed. `.env` and `.env.*.local` are gitignored; `.env.example`,
`.env.test.local.example` and `.env.docker` hold only development placeholders or
service hostnames. In production inject `DB_URL`, `REDIS_URL`, the JWT secrets,
`SENDGRID_API_KEY` and so on through your platform's secret manager. Logs redact the
`Authorization` and API-key headers and request-body fields such as passwords and tokens;
database query logging is off so bound parameters (hashes) never print. The redaction list
covers inbound requests only: do not log secrets or personal data yourself.

## HTTP headers

`helmet` applies a strict CSP to the API (everything denied, since an API loads nothing).
Only the development-only Scalar docs path gets the permissive CSP it needs. If you mount
the docs elsewhere, re-check it.

## Containers

The production image runs as an unprivileged user under `tini`, contains production
dependencies only (no pnpm, npm, sources or dev dependencies) and has Debian security
updates applied at build time. The Compose stack publishes everything on `127.0.0.1` with
development credentials (and Grafana with anonymous admin access): it is for local use only.

## Dependencies and CI

Dependabot opens weekly PRs for npm, GitHub Actions, Docker and Docker Compose. CI runs
`pnpm audit --audit-level=high`, lint, type-check, tests, an image build and smoke test,
and CodeQL. GitHub Actions are pinned by commit SHA with a version comment.
