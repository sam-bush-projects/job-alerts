# syntax=docker/dockerfile:1
# Images for Kubernetes (docs/specs/kubernetes-deploy.md): `docker build --target api|worker .`
# The pnpm workspace layout is kept on purpose: `pnpm deploy` would put the TypeScript sources of
# packages/* under node_modules, where Node refuses to strip types.

FROM node:26-slim AS base
LABEL org.opencontainers.image.source=https://github.com/sam-bush-projects/job-alerts
WORKDIR /app
# Keep in step with `packageManager` in package.json.
RUN npm i -g pnpm@12.26.0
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
