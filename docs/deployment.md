# Deployment

> The Dockerfile, `docker-compose.yaml` and the GitHub Actions workflows were written and
> reviewed carefully but **could not be built or run** in the environment they were
> authored in (no Docker daemon, no GitHub Actions). The same flow was reproduced without
> containers: `pnpm install --prod` in a clean directory, the compiled `dist/`, the
> production migration command, boot, `/livez` and `/readyz` (see
> [Verifying a release](#verifying-a-release)). Run `make docker-build` and the CI
> workflow once before relying on them.
>
> What was checked instead: every pinned GitHub Action SHA matches its commented tag, and
> the upstream releases behind each image tag exist (Postgres 18.7, Valkey 9.2.2, Mailpit
> v1.35.0, otel-lgtm 0.42.0, RedisInsight 3.10.2, Node 26.15.0, pnpm 12.29.0). That the
> tags exist on Docker Hub could not be checked from the sandbox.

## Version pins

Node.js and pnpm are pinned in four places that must agree. `scripts/check-pins.sh`
(CI job `pins`, and `make doctor`) fails when they drift:

| Pin  | Where                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------- |
| Node | `.node-version`, `package.json` `engines.node`, `Dockerfile` `ARG NODE_VERSION`, `ci.yaml` `NODE_VERSION`, README |
| pnpm | `package.json` `packageManager` and `engines.pnpm`, `Dockerfile` `ARG PNPM_VERSION`, `ci.yaml` `PNPM_VERSION`     |

To upgrade, change them together, then run `scripts/check-pins.sh`.

## Docker image

```bash
make docker-build        # docker build --target production, with the pinned versions
docker run --rm -p 3000:3000 --env-file .env.docker \
  -e DB_URL=... -e JWT_ACCESS_SECRET=... -e JWT_REFRESH_SECRET=... nestjs-boilerplate:local
```

Multi-stage build (`Dockerfile`, following [pnpm.io/docker](https://pnpm.io/docker)):

1. **`base`** - `node:<NODE_VERSION>-trixie-slim` plus a pinned pnpm (Corepack is no longer
   bundled with current Node releases, so pnpm is installed explicitly).
2. **`deps`** - all dependencies from the lockfile (`pnpm install --frozen-lockfile`).
3. **`build`** - `pnpm run build`. `nest build` also copies the i18n JSON and the `.hbs`
   email templates into `dist/` (`nest-cli.json` assets), so the Dockerfile needs no extra
   `COPY` lines for them.
4. **`prod-deps`** - a fresh `pnpm install --prod --frozen-lockfile` (not a prune of the
   full tree).
5. **`production`** - Node image with security updates applied, `tini` as PID 1,
   `dist/`, production `node_modules` and `package.json`, running as the unprivileged user
   `nestjs` (uid 1001). No pnpm, npm, sources or dev dependencies. `NODE_ENV=production`.
   `CMD ["node", "dist/main.js"]`.

The image's `HEALTHCHECK` calls `/livez` on `APP_PORT`.

## Environment

See `.env.example` for the documented list; everything is validated at boot. In
production you must provide at least: `NODE_ENV=production`, `DB_URL`, `REDIS_URL`,
`JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (two different values, 32+ characters;
placeholders containing `change-me` are refused in production and staging),
`APP_CORS_ORIGINS`, `APP_TRUST_PROXY` (your actual proxy, see
[`SECURITY.md`](../SECURITY.md#trusted-proxy-app_trust_proxy)), `FRONTEND_URL` (links in
emails), `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` and the SMTP or SendGrid settings.
Inject them as real environment variables (secret manager, orchestrator); a missing
`.env` file is fine. Real variables always win over a file.

`.env.docker` holds the service-hostname defaults for the Compose `app`/`migrate`
services. It contains no secrets.

## Migrations before every deploy

Migrations never run at app boot ([Database](./database.md)). Run them as a separate step
with the production image:

```bash
node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run
```

In Compose this is the `migrate` service; the `app` service waits for it to complete
successfully. In Kubernetes use a Job or an init step; in a pipeline, run it before rolling
the new version out. Create the first admin once with
`node dist/database/seeds/run-seed.js` (needs `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`).

## Docker Compose

```bash
make docker-up                          # infrastructure only (what `make dev` needs)
make docker-run                         # + migrate, then the built app (profile `app`)
docker compose --profile migrate run --rm migrate    # migrations only
```

| Service          | Image (pinned in the file)         | Local address                                         |
| ---------------- | ---------------------------------- | ----------------------------------------------------- |
| `postgres`       | `postgres:18.7-alpine`             | `127.0.0.1:5432`                                      |
| `valkey`         | `valkey/valkey:9.2.2-alpine`       | `127.0.0.1:6379` (cache, rate limit, queue)           |
| `redis-insight`  | `redis/redisinsight:3.10.2`        | `http://localhost:5540`                               |
| `mailpit`        | `axllent/mailpit:v1.35.0`          | `http://localhost:8025` (UI), `1025` (SMTP)           |
| `otel-lgtm`      | `grafana/otel-lgtm:0.42.0`         | `http://localhost:3001` (Grafana), OTLP `4317`/`4318` |
| `migrate`, `app` | built from `Dockerfile` (profiles) | `app` on `127.0.0.1:3000`                             |

Postgres 18 images keep data in a version-specific subdirectory of `/var/lib/postgresql`,
so the volume is mounted there, not at `.../data`. Everything is published on `127.0.0.1`
only; default credentials are for development.

Compose substitutes `${JWT_ACCESS_SECRET:?...}` for the whole file, so both secrets must
be **defined** for any `docker compose` command, even infrastructure-only ones. `make
setup` creates `.env` with development placeholders, which satisfies that for `make
docker-up`; the `app` container running with `NODE_ENV=production` then **refuses to boot**
on the placeholders. Replace them (`make gen-secrets` prints a fresh pair) before
`make docker-run`.

## Health checks

Three endpoints, served at the **server root, not under `/api`** (the global prefix
excludes them), public and never rate limited:

| Endpoint  | Checks                                 | Use for                        |
| --------- | -------------------------------------- | ------------------------------ |
| `/health` | Postgres, Redis (rate limiter), memory | diagnostics, dashboards        |
| `/readyz` | Postgres only                          | Kubernetes **readiness** probe |
| `/livez`  | nothing; static `{ "status": "ok" }`   | Kubernetes **liveness** probe  |

A down dependency fails `/health` and (for Postgres) `/readyz` with a `503` Problem
Details body that lists the per-indicator `checks`; `/livez` stays 200 so a database
outage does not restart pods. With Redis down `/livez` and `/readyz` stay 200 and
`/health` is 503. See [ADR-0004](./adr/0004-separate-liveness-and-readiness-probes.md).

```yaml
livenessProbe:
  httpGet: { path: /livez, port: 3000 }
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /readyz, port: 3000 }
  periodSeconds: 5
```

## Graceful shutdown

Always on (every environment): `setupGracefulShutdown()` handles `SIGTERM`/`SIGINT`,
stops the HTTP server, lets in-flight requests finish, closes the Nest modules (which
closes the BullMQ worker after its running jobs) and then flushes telemetry. The
shutdown logs `[http-terminator] Server closed successfully`.

Limits to know:

- The library's drain budget is **5 seconds** by default; connections still busy after
  that are cut. The app does not override it (`setupGracefulShutdown({ app })`).
- New connections can still be accepted during the drain, so keep the load balancer's
  deregistration delay and your orchestrator's termination grace period longer than that.
- `tini` forwards `SIGTERM` to Node; without an init process in front of Node, signals
  would not reach it as PID 1. CI's smoke test asserts that `docker stop` exits with 0.

Verified live: a request held 3 s inside Postgres when `SIGTERM` arrived completed with
200, the server logged the closure and the process exited 0.

## Running the queue worker separately

Set `QUEUE_WORKER_ENABLED=false` on API replicas and `true` on dedicated worker replicas
([Queues](./queues.md#running-the-worker)). Workers still serve HTTP (probes); give them no
public route.

## Routine maintenance

- Purge old rows of `refresh_tokens` and `one_time_tokens` on a schedule
  ([Authentication](./authentication.md#known-trade-offs)).
- Monitor warnings from `FailOpenThrottlerGuard`, `CacheService` and `EmailQueue`: they
  mean Redis is unreachable and protection or emails are being skipped
  ([ADR-0007](./adr/0007-fail-open-redis-dependencies.md)).
- Logs: `APP_LOG_SERVICE=opentelemetry` routes them through OTLP
  ([Observability](./observability.md)).

## Verifying a release

What CI does, and what you can repeat by hand without Docker:

```bash
pnpm install --prod --frozen-lockfile        # in a clean directory containing dist/
pnpm run migration:run:prod
pnpm run seed:prod
node dist/main.js &                          # then: curl /livez /readyz
```

CI's `docker` job builds the image, runs the migration and seed commands inside it,
starts the container, checks `/livez`, `/readyz`, a real login and the image's own
health status, then stops it with `SIGTERM` and asserts exit code 0.

## What this doc doesn't cover

Provisioning (cloud provider, load balancer, Kubernetes manifests, secret manager) is
deployment-target specific and outside this boilerplate.
