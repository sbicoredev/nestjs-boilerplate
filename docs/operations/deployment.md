# Deployment

What you need to run the app in production. For the image and Compose stack, see [Docker](docker.md). For the pipeline, see [CI/CD](ci-cd.md). Provisioning itself (cloud provider, load balancer, Kubernetes manifests, secret manager) depends on where you deploy and is outside this boilerplate.

## Deploy order

```mermaid
flowchart LR
    ci[CI passes] --> img[Build and publish image]
    img --> mig["Run migrations<br/>(one job, new image)"]
    mig -- success --> roll[Roll out API replicas]
    mig -- failure --> stop([Stop, keep the old version])
    roll --> ready{"/readyz returns 200?"}
    ready -- yes --> traffic([Receives traffic])
    ready -- no --> hold([Held out of rotation])
```

Migrations never run at app boot, so they are a step of their own. See [ADR 3](../adr/0003-explicit-migrations-not-boot-time-sync.md).

## Environment

In production you must provide at least:

| Variable                                  | Notes                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| `NODE_ENV=production`                     |                                                                                          |
| `DB_URL`                                  |                                                                                          |
| `REDIS_URL`                               |                                                                                          |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Two different values of 32 or more characters. Values containing `change-me` are refused |
| `APP_CORS_ORIGINS`                        | The exact origins of your frontends                                                      |
| `APP_TRUST_PROXY`                         | Your actual proxy setup. See [Security](security.md#trusted-proxy)                       |
| `FRONTEND_URL`                            | Used for links in emails                                                                 |
| `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`   |                                                                                          |
| SMTP or SendGrid settings                 | `SMTP_URL`, or `EMAIL_PROVIDER=sendgrid` with `SENDGRID_API_KEY`                         |

Inject them as real environment variables from your secret manager or orchestrator. A missing `.env` file is fine, and real variables always win over a file. The full list is in [Environment variables](../reference/environment-variables.md).

## Migrations

Run migrations as a separate step with the production image:

```bash
node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run
```

- In Compose this is the `migrate` service, and the `app` service waits for it to finish successfully.
- In Kubernetes, use a Job or an init step.
- In a pipeline, run it before rolling out the new version.

Create the first admin once with `node dist/database/seeds/run-seed.js`. It needs `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`.

## Health probes

Point your orchestrator at the three probes. They are at the server root, not under `/api`.

```yaml
livenessProbe:
  httpGet: { path: /livez, port: 3000 }
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /readyz, port: 3000 }
  periodSeconds: 5
```

The image's own `HEALTHCHECK` calls `/livez` on `APP_PORT`. See [Observability](observability.md#health-checks) for what each probe checks and why.

## Graceful shutdown

Always on, in every environment. On `SIGTERM` or `SIGINT`, `setupGracefulShutdown()`:

1. stops the HTTP server accepting work,
2. lets in-flight requests finish,
3. closes the Nest modules, which closes the BullMQ worker after its running jobs,
4. flushes telemetry.

The log shows `[http-terminator] Server closed successfully`.

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant T as tini (PID 1)
    participant N as Node app
    O->>T: SIGTERM
    T->>N: forward SIGTERM
    N->>N: stop accepting, drain in-flight requests (up to 5 s)
    N->>N: close modules and the queue worker
    N->>N: flush telemetry (up to 10 s)
    N-->>O: exit 0
```

Limits to plan around:

- The drain budget is **5 seconds** by default, and the app doesn't override it. Connections still busy after that are cut.
- New connections can still be accepted during the drain, so set your load balancer's deregistration delay and your orchestrator's termination grace period longer than that.
- `tini` forwards `SIGTERM` to Node. Without an init process, signals wouldn't reach Node running as PID 1. CI asserts that `docker stop` exits with code 0.

## Running the queue worker separately

Set `QUEUE_WORKER_ENABLED=false` on API replicas and `true` on dedicated worker replicas. Workers still serve HTTP for the probes, so give them no public route. See [Queues](../architecture/queues.md#running-the-worker).

## Routine maintenance

- Purge old rows of `refresh_tokens` and `one_time_tokens` on a schedule. See [Authentication](../architecture/authentication.md#trade-offs).
- Watch for warnings from `FailOpenThrottlerGuard`, `CacheService` and `EmailQueue`. They mean Redis is unreachable and protection or emails are being skipped. See [ADR 7](../adr/0007-fail-open-redis-dependencies.md).
- Set `APP_LOG_SERVICE=opentelemetry` to send logs over OTLP. See [Observability](observability.md).
- Bump Node and pnpm together. See [Configuration files](../reference/configuration-files.md#version-pins).

## Check a release without Docker

You can repeat what CI does without containers:

```bash
pnpm install --prod --frozen-lockfile        # in a clean directory containing dist/
pnpm run migration:run:prod
pnpm run seed:prod
node dist/main.js &                          # then: curl /livez and /readyz
```

CI's `docker` job builds the image, runs the migration and seed commands inside it, starts the container, checks `/livez`, `/readyz`, a real login and the image's own health status, then stops it with `SIGTERM` and asserts exit code 0.
