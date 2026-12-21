# Three images from one build: `--target web`, `--target worker` and `--target voice-gateway`.
# The worker image also runs one-off database jobs (see docs/runbooks/containers.md).
ARG NODE_IMAGE=node:24.22.1-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# Install from manifests only, so source edits do not invalidate the dependency layer.
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY apps/voice-gateway/package.json apps/voice-gateway/
COPY packages/adapters/package.json packages/adapters/
COPY packages/config/package.json packages/config/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY tsconfig.base.json tsconfig.json ./
COPY packages packages
COPY apps/web apps/web
RUN NEXT_OUTPUT=standalone pnpm --filter @rugo/web build

FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
# Code stays owned by root; the app user can write only Next's cache.
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
COPY --from=build /app/apps/web/public apps/web/public
RUN mkdir -p apps/web/.next/cache && chown node:node apps/web/.next/cache
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# Production dependencies of the worker and the packages it uses; no build tools or test code.
FROM base AS worker-deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/worker/package.json apps/worker/
COPY apps/voice-gateway/package.json apps/voice-gateway/
COPY packages/adapters/package.json packages/adapters/
COPY packages/config/package.json packages/config/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile --prod --filter @rugo/worker...

FROM ${NODE_IMAGE} AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=worker-deps /app ./
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/worker apps/worker
# Database jobs live beside the worker so they resolve its dependencies.
COPY scripts/env.ts scripts/db-migrate.ts scripts/db-bootstrap.ts apps/worker/db-scripts/
WORKDIR /app/apps/worker
USER node
CMD ["node", "--import", "tsx", "src/index.ts"]

# Voice gateway: holds live calls (browser test today, phone lines later). Production dependencies only.
FROM base AS gateway-deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/voice-gateway/package.json apps/voice-gateway/
COPY packages/adapters/package.json packages/adapters/
COPY packages/config/package.json packages/config/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile --prod --filter @rugo/voice-gateway...

FROM ${NODE_IMAGE} AS voice-gateway
ENV NODE_ENV=production PORT=3002 SCRIPT_AUDIO_DIR=/data/script-audio
WORKDIR /app
COPY --from=gateway-deps /app ./
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/voice-gateway apps/voice-gateway
RUN mkdir -p /data/script-audio && chown -R node:node /data
WORKDIR /app/apps/voice-gateway
USER node
EXPOSE 3002
CMD ["node", "--import", "tsx", "src/index.ts"]
