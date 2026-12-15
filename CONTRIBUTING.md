# Contributing

Thanks for helping out. This page covers the mechanics of making a change. To understand how the codebase fits together, start with the [architecture overview](docs/architecture/overview.md).

## Set up

```bash
make setup          # toolchain check, install, .env files
make docker-up      # Postgres, Valkey, Mailpit, Aspire Dashboard
make migration-run
make dev
```

This needs Node.js 26.15.0, pnpm 12.29.0 and Docker. See [Installation](docs/getting-started/installation.md).

## Branch names

Branch names must be `main` or `<type>/<description>`, where the type is one of `feature`, `hotfix`, `bugfix`, `refactor`, `test`, `chore` or `docs`. The description starts with a letter and uses letters, digits and hyphens. A pre-commit hook enforces this.

```text
feature/user-authentication
bugfix/fix-login-error
docs/add-api-instructions
```

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/). Commitlint checks every commit.

```text
feat(cache): add TTL override per key
fix(auth): correct token expiry check
docs(readme): fix lint script name
```

`lint-staged` runs Biome on staged files at commit time. A `pre-push` hook runs the type-check and the unit tests.

## Before you open a pull request

```bash
make check     # lint, typecheck and unit tests
make e2e       # needs Postgres and Redis
```

- **Tests.** Add or update tests with your change. See [Testing](docs/guides/testing.md).
- **Schema changes.** Run `make migration-gen NAME=...`, read the SQL, and commit the migration with the entity change.
- **New environment variables.** Add them to the config class, `.env.example`, `.env.test.local.example` and [Environment variables](docs/reference/environment-variables.md).
- **New feature module.** Follow [Adding a feature module](docs/guides/adding-a-feature-module.md). `todo` is the template.
- **Docs.** Update the page that describes anything you changed, in the same pull request. See [Writing docs](docs/contributing/writing-docs.md).

## Open the pull request

Open it against `main` and fill in the template. CI checks that the Node and pnpm pins agree, then runs lint, typecheck, unit tests with coverage thresholds, the build, `pnpm audit`, e2e tests against real Postgres and Valkey, the migration drift check, a Docker build and smoke test, and CodeQL. All checks must pass before merge. `make ci` reproduces everything except the Docker and CodeQL jobs. See [CI/CD](docs/operations/ci-cd.md).

## Architecture decisions

If your change makes a significant decision that is hard to reverse, such as a new dependency or a structural pattern, add an ADR under [`docs/adr/`](docs/adr/README.md) using [the template](docs/adr/0000-template.md). Don't write ADRs after the fact for existing decisions.

## Bugs and feature requests

Open an issue. For a bug, include steps to reproduce. For a feature, describe the problem you're trying to solve. For security issues, don't open a public issue. See [`SECURITY.md`](SECURITY.md).

## More detail

[Development workflow](docs/contributing/development-workflow.md) and [Code conventions](docs/contributing/code-conventions.md) have the full version. This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
