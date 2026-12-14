# Development workflow

How to propose a change to this repository. The short version is in [`CONTRIBUTING.md`](../../CONTRIBUTING.md). This page has the detail.

## Set up

Follow [Installation](../getting-started/installation.md). In short:

```bash
make setup
make docker-up
make migration-run
make dev
```

This needs Node 26.15.0 and pnpm 12.29.0. `pnpm install` also installs the Husky hooks (the `prepare` script).

## Branch names

The `pre-commit` hook enforces the format and rejects the commit otherwise.

Format: `<type>/<description>`

- Types: `feature`, `hotfix`, `bugfix`, `refactor`, `test`, `chore`, `docs`.
- The description starts with a letter and uses letters, numbers and hyphens.
- `main` is also allowed.

```text
feature/user-authentication
hotfix/urgent-patch-crash
bugfix/fix-login-error
refactor/remove-unused-code
test/add-unit-tests
chore/update-docker-compose
docs/add-api-instructions
```

Not allowed: `feature/Add_avatars` (underscore), `feature/123-avatars` (starts with a digit), `fix/login` (unknown type) and `my-branch` (no type).

## Commits

Commits follow [Conventional Commits](https://www.conventionalcommits.org/), checked by Commitlint in the `commit-msg` hook.

```text
feat(cache): add TTL override per key
fix(auth): correct token expiry check
docs(readme): fix lint script name
```

## Git hooks

| Hook         | Runs                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `pre-commit` | Branch name check, then `lint-staged`, which runs `ultracite fix` on staged files, Markdown included |
| `commit-msg` | Commitlint                                                                                           |
| `pre-push`   | `tsc -v`, then the type-check and the unit tests                                                     |

If `ultracite fix` rewrites a file at commit time, stage the result and commit again. E2E tests need services, so they run in CI or through `make e2e`.

## Before you open a pull request

```bash
make check     # lint, typecheck and unit tests
make e2e       # needs Postgres and Redis
```

`make ci` runs everything CI does except the Docker and CodeQL jobs.

Then:

- **Tests.** Add or update tests with the change. See [Testing](../guides/testing.md).
- **Schema changes.** Generate a migration with `make migration-gen NAME=...`, read the SQL, and commit it with the entity change. CI fails on drift.
- **New environment variables.** Add them to the config class, `.env.example`, `.env.test.local.example` (and `.env.docker` if the container needs them), and [Environment variables](../reference/environment-variables.md).
- **New feature module.** Follow [Adding a feature module](../guides/adding-a-feature-module.md).
- **Docs.** Update the page that describes anything you changed, in the same pull request. See [Writing docs](writing-docs.md).
- **Architecture decisions.** If the change makes a significant decision that is hard to reverse, such as a new dependency or a structural pattern, add an ADR. See [Architecture decision records](#architecture-decision-records).

## Open the pull request

Open it against `main` and fill in the template. It maps to what CI checks:

1. `pins`: Node and pnpm versions agree.
2. `lint`, `typecheck`, `unit` (with coverage thresholds) and `build`.
3. `audit`: `pnpm audit` at high severity.
4. `e2e`: against real Postgres and Valkey.
5. `migrations`: apply, drift check, revert and re-apply.
6. `docker`: image build and smoke test.
7. CodeQL.

All checks must pass before merge. See [CI/CD](../operations/ci-cd.md).

## Architecture decision records

ADRs live in [`docs/adr/`](../adr/README.md). Write one when a decision is significant and future contributors would otherwise argue about it again. Copy [`0000-template.md`](../adr/0000-template.md), number it, and link it from the [ADR index](../adr/README.md). Don't write ADRs after the fact for every existing decision.

## Reporting bugs and requesting features

Open an issue with reproduction steps for a bug, or the problem you're trying to solve for a feature. For security issues, don't open a public issue. See [`SECURITY.md`](../../SECURITY.md).
