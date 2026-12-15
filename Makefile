# Developer entry points. Run `make` (or `make help`) for the list.
#
# Every target is a thin wrapper over a package.json script or a docker
# command, so nothing here is required: it is just the documented way to
# run them. Version pins live in .node-version and package.json
# (`packageManager`); `make doctor` verifies your toolchain against them.

.DEFAULT_GOAL := help
SHELL := /usr/bin/env bash
.SHELLFLAGS := -eu -o pipefail -c

PNPM            ?= pnpm
MIGRATIONS_DIR  := src/database/migrations
IMAGE           ?= nestjs-boilerplate:local
NODE_VERSION    := $(shell tr -d '[:space:]' < .node-version)
PNPM_VERSION    := $(shell sed -n 's/.*"packageManager": *"pnpm@\([^"+]*\).*/\1/p' package.json)

.PHONY: help doctor setup install dev debug build start lint lint-fix typecheck \
        test test-watch cov e2e check ci \
        migration-new migration-gen migration-run migration-revert migration-show migration-check \
        seed \
        docker-up docker-down docker-logs docker-ps docker-reset \
        docker-build docker-run docker-migrate \
        clean distclean audit outdated gen-secrets

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "Usage: make \033[36m<target>\033[0m\n"} \
		/^[a-zA-Z0-9_-]+:.*##/ { printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2 } \
		/^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) }' $(MAKEFILE_LIST)

##@ Setup
doctor: ## Check that node and pnpm match the pins (.node-version, packageManager) and the pins agree
	@scripts/check-pins.sh --runtime
	@command -v docker >/dev/null 2>&1 && echo "  ok   docker $$(docker --version | cut -d' ' -f3 | tr -d ,)" \
		|| echo "  note docker not found (only needed for the docker-* targets)"

setup: doctor install ## First-time setup: check toolchain, install deps, create .env and .env.test.local
	@[ -f .env ] || { cp .env.example .env && echo "created .env from .env.example"; }
	@[ -f .env.test.local ] || { cp .env.test.local.example .env.test.local && echo "created .env.test.local"; }
	@echo
	@echo "Next: make docker-up && make migration-run && make seed && make dev"

install: ## Install dependencies from the lockfile
	$(PNPM) install --frozen-lockfile

gen-secrets: ## Print a fresh pair of JWT secrets (paste them over the placeholders in .env)
	@echo "JWT_ACCESS_SECRET=$$(openssl rand -base64 48 | tr -d '\n')"
	@echo "JWT_REFRESH_SECRET=$$(openssl rand -base64 48 | tr -d '\n')"

##@ Run
dev: ## Start the app in watch mode (needs `make docker-up` + `make migration-run`)
	$(PNPM) run start:dev

debug: ## Start the app in watch mode with the Node inspector attached
	$(PNPM) run start:debug

build: ## Compile to dist/ (Nest CLI via the TypeScript 6 alias)
	$(PNPM) run build

start: build ## Build, then run the compiled app (node dist/main)
	$(PNPM) run start:prod

##@ Quality
lint: ## Lint and format check (Biome via Ultracite)
	$(PNPM) run lint

lint-fix: ## Auto-fix lint and formatting issues
	$(PNPM) run lint:fix

typecheck: ## Type-check src/ and test/ with TypeScript 7
	@$(PNPM) exec tsc -v
	$(PNPM) run typecheck

test: ## Unit tests
	$(PNPM) run test

test-watch: ## Unit tests in watch mode
	$(PNPM) run test:watch

cov: ## Unit tests with coverage (fails below the thresholds in vitest.config.ts)
	$(PNPM) run test:cov

e2e: ## E2E tests against local Postgres + Redis (migrates the test database first)
	@[ -f .env.test.local ] || { echo "missing .env.test.local: run 'make setup' (or copy .env.test.local.example)"; exit 1; }
	NODE_ENV=test $(PNPM) run migration:run
	$(PNPM) run test:e2e

check: lint typecheck test ## Fast local gate: lint + typecheck + unit tests

ci: ## Everything CI runs except Docker: pins, lint, typecheck, coverage, build, e2e, migration drift
	scripts/check-pins.sh
	$(MAKE) lint typecheck cov build e2e
	NODE_ENV=test $(MAKE) migration-check

##@ Database
migration-new: ## Create an empty migration to hand-write: make migration-new NAME=add-foo
	@[ -n "$(NAME)" ] || { echo "usage: make migration-new NAME=<kebab-case-name>"; exit 1; }
	$(PNPM) run migration:create $(MIGRATIONS_DIR)/$(NAME)

migration-gen: ## Generate a migration from entity changes: make migration-gen NAME=add-foo
	@[ -n "$(NAME)" ] || { echo "usage: make migration-gen NAME=<kebab-case-name>"; exit 1; }
	$(PNPM) run migration:generate $(MIGRATIONS_DIR)/$(NAME)

migration-run: ## Apply pending migrations
	$(PNPM) run migration:run

migration-revert: ## Revert the last applied migration
	$(PNPM) run migration:revert

migration-show: ## List migrations and whether they are applied
	$(PNPM) run migration:show

migration-check: ## Fail (exit 1) if entities and migrations have drifted apart
	$(PNPM) run migration:check

seed: ## Create the admin user from SEED_ADMIN_* (idempotent)
	$(PNPM) run seed

##@ Docker
docker-up: ## Start the infrastructure: Postgres, Valkey, RedisInsight, Mailpit, Aspire Dashboard
	docker compose up -d

docker-down: ## Stop the stack (keeps volumes)
	docker compose down

docker-logs: ## Follow the stack logs
	docker compose logs -f

docker-ps: ## Show the stack's containers
	docker compose --profile app ps

docker-reset: ## DELETE all volumes (database included) and start fresh: make docker-reset FORCE=1
	@[ "$(FORCE)" = "1" ] || { echo "This deletes the Postgres data and every other volume. Re-run with FORCE=1."; exit 1; }
	docker compose --profile app down --volumes --remove-orphans
	docker compose up -d

docker-build: ## Build the production image (IMAGE=nestjs-boilerplate:local) with the pinned Node and pnpm
	docker build --target production \
		--build-arg NODE_VERSION=$(NODE_VERSION) --build-arg PNPM_VERSION=$(PNPM_VERSION) \
		-t $(IMAGE) .

docker-run: ## Run the built app container (profile `app`: migrations, then the app); needs real JWT secrets
	docker compose --profile app up -d --build

docker-migrate: ## Apply migrations with the production image (profile `migrate`)
	docker compose --profile migrate run --rm --build migrate

##@ Maintenance
clean: ## Remove build output and coverage
	rm -rf dist coverage

distclean: clean ## Also remove node_modules
	rm -rf node_modules

audit: ## Audit dependencies (fails on high severity)
	$(PNPM) audit --audit-level=high

outdated: ## List outdated dependencies
	-$(PNPM) outdated
