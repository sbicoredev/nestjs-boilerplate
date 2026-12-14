# Security

What the boilerplate does for you, what you must configure per environment, and a production checklist. To report a vulnerability privately, see [`SECURITY.md`](../../SECURITY.md).

## Built-in controls

| Area                 | Control                                                                                                                                            | Where                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Authorization        | Every route needs a valid access token unless marked `@Public()`. Roles are enforced with `@Roles()`                                               | `src/modules/auth`                                  |
| Tokens               | Short-lived stateless access tokens. Refresh tokens use a different secret, are stored hashed, rotated on every use, and reuse revokes the session | [Authentication](../architecture/authentication.md) |
| Secrets              | Secrets must be 32 or more characters and different. `change-me` placeholders are refused in production and staging                                | `src/configs/auth.config.ts`                        |
| Passwords            | scrypt through `node:crypto`. Never stored or logged in clear. Unknown accounts cost the same work as real ones                                    | `src/modules/auth/password.ts`                      |
| Credential endpoints | 10 requests per minute per IP and route                                                                                                            | `AuthController`                                    |
| Rate limiting        | Global, Redis-backed, stricter on auth routes. Fails open by default                                                                               | [Rate limiting](../architecture/rate-limiting.md)   |
| Headers              | Strict Helmet CSP for the API, since an API loads nothing. A permissive one only on the development docs path                                      | `src/common/constants/security.ts`                  |
| CORS                 | Closed unless `APP_CORS_ORIGINS` is set                                                                                                            | `src/app.setup.ts`                                  |
| Trusted proxy        | Driven entirely by `APP_TRUST_PROXY`, never hardcoded to `true`                                                                                    | `src/app.setup.ts`                                  |
| Input validation     | Global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`                                                                                | `src/app.module.ts`                                 |
| Errors               | Unexpected errors are masked as a generic 500. Stack traces go to logs only                                                                        | [Error handling](../architecture/error-handling.md) |
| Logging              | Redacts `Authorization` and API-key headers and sensitive body fields. Query logging is off so bound parameters never print                        | [Observability](observability.md#logging)           |
| Database             | TLS on by default. Query logging off                                                                                                               | `src/core/database/`                                |
| Containers           | Non-root user, `tini`, production dependencies only, Debian security updates at build time                                                         | [Docker](docker.md)                                 |
| Supply chain         | Weekly Dependabot, `pnpm audit`, CodeQL, GitHub Actions pinned by SHA                                                                              | [CI/CD](ci-cd.md)                                   |

## Trusted proxy

`app.set('trust proxy', ...)` in `configureApp()` is driven by `APP_TRUST_PROXY`. Setting it to `true` blindly would make Express trust `X-Forwarded-For` from any client. A caller could then spoof its source IP and defeat IP-based rate limiting.

| Your setup                                            | Set `APP_TRUST_PROXY` to                                                |
| ----------------------------------------------------- | ----------------------------------------------------------------------- |
| Behind one reverse proxy or load balancer you control | Its IP address, or `loopback` for a proxy on the same host              |
| In Docker's bridge network                            | `uniquelocal`, which covers the private ranges. `.env.docker` uses this |
| Not behind a proxy                                    | `false`                                                                 |
| Several hops                                          | A comma-separated list, evaluated in order                              |

## CORS

`APP_CORS_ORIGINS` is closed (`false`) by default. For production, set a comma-separated allow-list of exact origins. The `127.0.0.1` twin of a `localhost` origin is added automatically, and no other variants are. Avoid `*`: the app sends `credentials: true`, and browsers reject `*` together with credentials.

## Database TLS

`DB_ENABLE_SSL` defaults to `true`. Set it to `false` only for local databases that don't terminate TLS, as `.env.example` does for the Compose Postgres.

If your provider's certificate doesn't chain to a public CA, set `DB_SSL_REJECT_UNAUTHORIZED=false` instead of disabling SSL. That keeps encryption in transit and skips only the chain verification.

## Rate limiting and Redis

The limiter fails open when Redis is unreachable (`RATE_LIMIT_FAIL_OPEN=true`, the default). Requests are let through and a warning is logged, so brute-force protection on login is off during a Redis outage. Set `RATE_LIMIT_FAIL_OPEN=false` to fail closed with 500s instead. Health probes are never throttled.

Cache entries, rate-limit counters and BullMQ jobs all live in Redis. Queued email jobs contain one-time-token links in clear text until they are removed. Redis must not be reachable from untrusted networks: use a private network, authentication and TLS where appropriate. Compose publishes Valkey on `127.0.0.1` only.

## Secrets

No secrets are committed. `.env` and `.env.*.local` are gitignored. `.env.example`, `.env.test.local.example` and `.env.docker` hold only development placeholders or service hostnames.

In production, inject `DB_URL`, `REDIS_URL`, the JWT secrets, `SENDGRID_API_KEY` and the rest through your platform's secret manager. Rotate JWT secrets there, and note that rotating them invalidates every issued token.

Log redaction covers inbound requests only. Don't log secrets or personal data in your own code. `EmailService.send()` never logs the recipient for this reason.

## Known trade-offs

- Access tokens can't be revoked before they expire.
- `POST /auth/register` answers 409 for an existing email, which allows account enumeration. The throttle limits it.
- `refresh_tokens` and `one_time_tokens` need a periodic purge.
- Email verification is recorded but not enforced at login.

Details and options are in [Authentication](../architecture/authentication.md#trade-offs).

## Production checklist

- [ ] `NODE_ENV=production`
- [ ] `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are real, different, and at least 32 characters
- [ ] `APP_TRUST_PROXY` matches your proxy setup
- [ ] `APP_CORS_ORIGINS` lists only your real origins
- [ ] `DB_ENABLE_SSL=true` (or you have a reason to use `false`)
- [ ] Redis is on a private network with authentication
- [ ] `APP_DEBUG=false`
- [ ] `FRONTEND_URL`, `EMAIL_FROM_ADDRESS` and `EMAIL_FROM_NAME` are set, with working SMTP or SendGrid settings
- [ ] Migrations run as their own step before the new version takes traffic
- [ ] A scheduled purge of `refresh_tokens` and `one_time_tokens` exists
- [ ] Liveness and readiness probes use `/livez` and `/readyz`
- [ ] You alert on the Redis-unreachable warnings
- [ ] The Compose stack is not used as a production environment. It is for local use only
