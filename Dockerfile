# syntax=docker/dockerfile:1
# Images for Kubernetes: `docker build --target api|web|worker .`
# (docs/specs/kubernetes-deploy.md; web: docs/specs/watch-dashboard.md)
# The pnpm workspace layout is kept on purpose: `pnpm deploy` would put the TypeScript sources of
# packages/* under node_modules, where Node refuses to strip types.

# Keep in step with `packageManager` in package.json.
ARG PNPM_VERSION=12.26.0

# What `pnpm install` reads, shared by the builds that install.
FROM scratch AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# `pnpm install` fails without the files named in `patchedDependencies`.
COPY patches patches
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/db/package.json packages/db/
COPY packages/harness/package.json packages/harness/
COPY packages/retro/package.json packages/retro/
COPY packages/shared/package.json packages/shared/
COPY packages/test-utils/package.json packages/test-utils/

FROM node:26-slim AS base
LABEL org.opencontainers.image.source=https://github.com/sam-bush-projects/job-alerts
ARG PNPM_VERSION
WORKDIR /app
RUN npm i -g pnpm@$PNPM_VERSION
COPY --from=manifests / ./

FROM base AS api-deps
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@job-alerts/api..."

FROM base AS worker-deps
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@job-alerts/worker..."

FROM api-deps AS api
COPY packages/db packages/db
COPY packages/shared packages/shared
COPY apps/api apps/api
ENV NODE_ENV=production
WORKDIR /app/apps/api
USER 10001
CMD ["node","src/main.ts"]

FROM worker-deps AS worker
COPY packages/db packages/db
COPY packages/shared packages/shared
COPY apps/worker apps/worker
ENV NODE_ENV=production
WORKDIR /app/apps/worker
USER 10001
CMD ["node","src/main.ts"]

# `next build` runs on the build machine, because it's slow under QEMU and its output is JavaScript.
FROM --platform=$BUILDPLATFORM node:26-slim AS web-build
ARG PNPM_VERSION
WORKDIR /app
RUN npm i -g pnpm@$PNPM_VERSION
COPY --from=manifests / ./
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@job-alerts/web..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/apps/web
RUN node_modules/.bin/next build

FROM node:26-slim AS web
LABEL org.opencontainers.image.source=https://github.com/sam-bush-projects/job-alerts
WORKDIR /app
# The standalone output holds the server and its dependencies, but not the static files.
COPY --from=web-build /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static apps/web/.next/static
# Next writes here, and logs an error on every image request if it can't.
RUN install -d -o 10001 apps/web/.next/cache
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/apps/web
USER 10001
CMD ["node","server.js"]
