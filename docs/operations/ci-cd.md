# CI/CD

GitHub Actions run on every pull request and on every push to `main`. Reproduce most of it locally with `make ci`.

## Workflows

| File                            | Runs on                                        | Purpose                                       |
| ------------------------------- | ---------------------------------------------- | --------------------------------------------- |
| `.github/workflows/ci.yaml`     | pull requests, pushes to `main`                | Build, test and verify                        |
| `.github/workflows/codeql.yaml` | pull requests and pushes to `main`, and weekly | CodeQL analysis for JavaScript and TypeScript |

Superseded runs of the same pull request are cancelled. Actions are pinned by commit SHA with the version in a comment, and the workflow has read-only `contents` permission.

## Pipeline

```mermaid
flowchart LR
    trigger([Pull request or push to main])
    trigger --> pins["pins<br/>versions agree"]
    trigger --> lint[lint]
    trigger --> type[typecheck]
    trigger --> unit["unit<br/>coverage thresholds"]
    trigger --> build["build<br/>dist is complete"]
    trigger --> audit["audit<br/>high severity"]
    trigger --> e2e["e2e<br/>Postgres and Valkey services"]
    trigger --> mig["migrations<br/>apply, drift, revert"]
    trigger --> docker["docker<br/>build and smoke test"]
```

All jobs run in parallel. None depends on another.

| Job          | What it does                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `pins`       | Runs `scripts/check-pins.sh`. Node and pnpm versions must agree everywhere                                                                  |
| `lint`       | `pnpm run lint`                                                                                                                             |
| `typecheck`  | Prints `tsc -v`, then `pnpm run typecheck`                                                                                                  |
| `unit`       | `pnpm run test:cov`. Fails below the thresholds, and uploads the coverage report (kept 14 days)                                             |
| `build`      | `pnpm run build`, then checks that `dist/main.js`, the migrations, the email templates and the English locale files exist                   |
| `audit`      | `pnpm audit --audit-level=high`                                                                                                             |
| `e2e`        | Postgres 18.7 and Valkey service containers. Copies `.env.test.local.example` to `.env.test.local`, applies migrations, then runs the suite |
| `migrations` | Applies all migrations to an empty database, runs `migration:check` for drift, then reverts and re-applies the latest migration             |
| `docker`     | Builds the production image and smoke-tests it (see below)                                                                                  |

### Docker job

1. Builds the `production` target with the pinned Node and pnpm versions, using the GitHub Actions cache.
2. Starts Postgres and Valkey on a throwaway Docker network.
3. Runs migrations with the production command (plain `node`, no pnpm or tsx).
4. Seeds an admin user.
5. Starts the app container.
6. Checks `/livez`, `/readyz`, a real login, and that the image's own `HEALTHCHECK` reports healthy.
7. Stops the container with `SIGTERM` and asserts exit code 0.

## When you add a required variable

If you add a required environment variable, add it to `.env.test.local.example` (the e2e job copies that file), to `.env.example`, and to `.env.docker` if the container needs it. Otherwise CI fails at boot.

## Dependency updates

Dependabot opens weekly pull requests for npm, GitHub Actions, Docker and Docker Compose. npm updates are grouped for `@nestjs/*`, `@opentelemetry/*` and `@types/*`. It ignores major updates of `@keyv/redis`. See [Caching](../architecture/caching.md#the-two-tiers).

## What `make ci` does

Pins, lint, typecheck, coverage, build, e2e and the migration drift check. It skips the Docker job and CodeQL.
