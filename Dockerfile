# syntax=docker/dockerfile:1
#
# Multi-stage build following https://pnpm.io/docker:
#   deps       all dependencies (incl. dev), needed to compile
#   build      nest build -> dist/ (also copies the i18n JSON and email
#              .hbs assets, see nest-cli.json)
#   prod-deps  `pnpm install --prod` (production dependencies only)
#   production the runtime image: node + dist + production node_modules.
#              No pnpm, no npm, no sources, no dev dependencies.
#
# Version pins. NODE_VERSION and PNPM_VERSION must match package.json
# (`packageManager`, `engines`), .node-version and .github/workflows/ci.yaml.
# `make doctor` (and the CI "pins" step) fail when they drift apart.
ARG NODE_VERSION=26.15.0
ARG PNPM_VERSION=12.29.0

# ---------------------------------------------------------------------------
# base: Node + a pinned pnpm. Corepack is no longer bundled with Node 25+,
# so pnpm is installed explicitly, at exactly the version package.json pins.
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-trixie-slim AS base
ARG PNPM_VERSION
RUN npm install --global "pnpm@${PNPM_VERSION}"
# husky's `prepare` script has no .git directory to hook into in a build.
ENV HUSKY=0
WORKDIR /app

# ---------------------------------------------------------------------------
# deps: every dependency, installed from the lockfile only (layer is cached
# until package.json / the lockfile change).
# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# ---------------------------------------------------------------------------
# build: compile TypeScript -> dist/.
# ---------------------------------------------------------------------------
FROM deps AS build
COPY . .
RUN pnpm run build

# ---------------------------------------------------------------------------
# prod-deps: production dependencies only, installed fresh from the
# lockfile (not pruned out of the full tree).
# ---------------------------------------------------------------------------
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --prod --frozen-lockfile

# ---------------------------------------------------------------------------
# production: the runtime image.
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-trixie-slim AS production

# `apt-get upgrade` takes the Debian security updates released after the base
# image was built (it upgrades installed packages and adds none). Package
# versions are deliberately not pinned: a Debian revision disappears from the
# mirror at the next point release, so the base image tag is the pin.
# tini is PID 1: it forwards SIGTERM to node and reaps zombie processes.
# npm/npx are removed: nothing in the runtime image installs packages.
RUN apt-get update \
    && apt-get upgrade --yes \
    && apt-get install --yes --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

WORKDIR /app
ENV NODE_ENV=production

# Unprivileged user (node:*-slim is Debian: groupadd/useradd, not BusyBox).
RUN groupadd -r -g 1001 nodejs && useradd -r -g nodejs -u 1001 nestjs

COPY --from=prod-deps --chown=nestjs:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=nestjs:nodejs /app/dist ./dist
COPY --chown=nestjs:nodejs package.json ./package.json

USER nestjs
EXPOSE 3000
# Prometheus scrape listener (METRICS_PORT). Do not route it via public ingress.
EXPOSE 9464

# /livez is a static liveness check (it does not touch Postgres or Redis, so a
# dependency outage never makes the orchestrator restart the container).
# It lives at the server root, outside APP_ROUTE_PREFIX. Uses APP_PORT.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:' + (process.env.APP_PORT || 3000) + '/livez', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

# One-off tasks reuse this image and override the command, e.g.
#   node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run
#   node dist/database/seeds/run-seed.js
ENTRYPOINT ["tini", "--"]
CMD ["node", "dist/main.js"]
