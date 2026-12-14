# Configuration files

What each file at the repository root does and when you'd touch it. For environment variables, see [Environment variables](environment-variables.md).

## Overview

| File                      | Purpose                                                                    |
| ------------------------- | -------------------------------------------------------------------------- |
| `package.json`            | Scripts, dependencies, `engines`, `packageManager`, `lint-staged`          |
| `pnpm-workspace.yaml`     | pnpm 12 settings: allowed build scripts, release-age exclusions, overrides |
| `pnpm-lock.yaml`          | Lockfile. Installs use `--frozen-lockfile`                                 |
| `.node-version`           | The pinned Node.js version                                                 |
| `nest-cli.json`           | Nest CLI build settings and copied assets                                  |
| `tsconfig.json`           | Base TypeScript settings                                                   |
| `tsconfig.build.json`     | Build settings used by `nest build`                                        |
| `tsconfig.test.json`      | What `pnpm run typecheck` covers                                           |
| `vitest.config.ts`        | Unit tests and coverage thresholds                                         |
| `vitest.config.e2e.ts`    | End-to-end tests                                                           |
| `biome.jsonc`             | Lint and format rules, through Ultracite                                   |
| `commitlint.config.mjs`   | Conventional Commits rules                                                 |
| `Dockerfile`              | Multi-stage production image                                               |
| `docker-compose.yaml`     | Local infrastructure and the optional `app` and `migrate` services         |
| `.dockerignore`           | Keeps secrets, tests and Git data out of the build context                 |
| `.env.example`            | Local development variables                                                |
| `.env.test.local.example` | End-to-end test variables                                                  |
| `.env.docker`             | Variables for the Compose `app` and `migrate` services                     |
| `Makefile`                | Shortcuts. See [Makefile](makefile.md)                                     |
| `.husky/`                 | Git hooks                                                                  |
| `.github/`                | CI, CodeQL, Dependabot, issue and pull request templates, code owners      |

## Version pins

Node.js and pnpm are pinned in several places that must agree.

| Pin  | Where                                                                                                                       |
| ---- | --------------------------------------------------------------------------------------------------------------------------- |
| Node | `.node-version`, `package.json` `engines.node`, `Dockerfile` `ARG NODE_VERSION`, `ci.yaml` `NODE_VERSION`, the README badge |
| pnpm | `package.json` `packageManager` and `engines.pnpm`, `Dockerfile` `ARG PNPM_VERSION`, `ci.yaml` `PNPM_VERSION`               |

`scripts/check-pins.sh` checks them. It runs as the `pins` CI job and as part of `make doctor`. To upgrade, change them all together, then run the script.

## TypeScript

Two compilers are installed. `tsc` is TypeScript 7 and does the type-check. `tsc6` and the `typescript` module that tools import are TypeScript 6, and the Nest CLI uses them to build. See [ADR 5](../adr/0005-typescript-7-and-6-side-by-side.md).

| File                  | Role                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsconfig.json`       | Base. `nodenext` modules, target ES2023, decorators and decorator metadata on, `strict` with `noUncheckedIndexedAccess` and `noImplicitReturns`, and the `~/*` path alias |
| `tsconfig.build.json` | Extends the base. Excludes `test`, `dist`, specs and `src/generated`                                                                                                      |
| `tsconfig.test.json`  | Extends the base with `noEmit`. Includes `src`, `test` and both Vitest configs                                                                                            |

`noImplicitAny` and `strictPropertyInitialization` are off, which suits decorated classes and DTOs.

## Nest CLI (`nest-cli.json`)

`deleteOutDir` is on, and two asset globs are copied into `dist/`: the i18n files and the email templates. If you add another directory of non-TypeScript runtime files, add a glob here.

## pnpm (`pnpm-workspace.yaml`)

pnpm 12 keeps its settings here rather than in `.npmrc` or `package.json`.

- `allowBuilds` lists the dependencies allowed to run install scripts. Anything else is blocked, and pnpm reports it as "awaiting build approval". `msgpackr-extract` and `ultracite` are explicitly denied, because they are optional.
- `minimumReleaseAgeExclude` lists packages exempt from the minimum release age.
- `overrides` pins transitive dependencies that had known high-severity advisories. Each is scoped to the vulnerable path where possible.

## Vitest

| File                   | Include                  | Notes                                                                               |
| ---------------------- | ------------------------ | ----------------------------------------------------------------------------------- |
| `vitest.config.ts`     | `*.spec.ts` under `src/` | SWC compile, v8 coverage with thresholds, and a list of excluded wiring files       |
| `vitest.config.e2e.ts` | `test/**/*.e2e-spec.ts`  | Files run serially (`fileParallelism: false`), 30 s test timeout, 60 s hook timeout |

Both define the `~` alias. See [Testing](../guides/testing.md).

## Biome (`biome.jsonc`)

Extends `ultracite/biome/core` and `ultracite/biome/nestjs`. Notable settings:

- `useImportExtensions` is an error with `forceJsExtensions`, so relative imports end in `.js`, even in TypeScript files.
- Parameter decorators are enabled in the parser.
- Imports are organised into groups: Node and URL, packages, `~/` aliases, then relative paths, with blank lines between.
- Some style rules are turned off to suit NestJS, such as `useImportType`, `noParameterProperties` and `useThisInClassMethods`.

There is no ESLint or Prettier config.

## Commitlint (`commitlint.config.mjs`)

Extends `@commitlint/config-conventional`. The `commit-msg` hook runs it.

## Docker

| File                  | Notes                                                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `Dockerfile`          | Five stages: `base`, `deps`, `build`, `prod-deps`, `production`. See [Docker](../operations/docker.md)                                          |
| `docker-compose.yaml` | Infrastructure services, plus `migrate` and `app` behind profiles                                                                               |
| `.dockerignore`       | Excludes `node_modules`, `dist`, `.git`, `.github`, `.husky`, `.env` and `.env.*` (except `.env.example`), `test` and `README.md`, among others |

## GitHub

| File                               | Purpose                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `.github/workflows/ci.yaml`        | The CI pipeline. See [CI/CD](../operations/ci-cd.md)                          |
| `.github/workflows/codeql.yaml`    | CodeQL analysis on pull requests, pushes to `main` and weekly                 |
| `.github/actions/setup`            | Shared composite action: installs pnpm and Node, then the locked dependencies |
| `.github/dependabot.yaml`          | Weekly updates for npm, GitHub Actions, Docker and Docker Compose             |
| `.github/CODEOWNERS`               | Default reviewers                                                             |
| `.github/ISSUE_TEMPLATE/`          | Bug report and feature request forms                                          |
| `.github/PULL_REQUEST_TEMPLATE.md` | The pull request checklist                                                    |
