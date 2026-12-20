# The web app as an image. GitHub builds it (.github/workflows/image.yml), never
# the server. Nothing secret goes in: settings are given when it starts, and the
# database, EPUBs, audio and the phone app's APK live in /data, outside it.
FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN npm install --global pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter web
COPY apps/web ./apps/web
RUN pnpm --filter web build && rm -rf apps/web/.next/cache

FROM base AS packages
RUN pnpm install --frozen-lockfile --prod --filter web

FROM node:24-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 BOOKLY_DATA_DIR=/data
# The narration relay (scripts/narrate.mjs) also runs its scripts from here.
WORKDIR /app/apps/web
COPY --from=packages /app/node_modules /app/node_modules
COPY --from=packages /app/apps/web/node_modules ./node_modules
COPY --from=build /app/apps/web/.next ./.next
COPY --from=build /app/apps/web/public ./public
COPY apps/web/package.json apps/web/server.mjs apps/web/next.config.ts ./
CMD ["node", "server.mjs"]
