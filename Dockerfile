# RCON Admin panel. Build:  docker build -t rcon-admin .
# Run with compose.yaml, which publishes the ports on 127.0.0.1 only. With plain docker run, always
# publish on loopback:  docker run -p 127.0.0.1:8742:8742 -v rcon-data:/data rcon-admin
# (a bare "-p 8742:8742" exposes the panel on every interface of the host).

FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/agent/package.json apps/agent/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps apps
RUN pnpm --filter @rcon/web build && pnpm --filter @rcon/server build

# Production dependencies only, at the exact versions of the lockfile (workspace packages are bundled
# into dist by tsup).
FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/agent/package.json apps/agent/
RUN pnpm install --frozen-lockfile --prod --filter @rcon/server

FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    RCON_IN_CONTAINER=1 \
    HOST=0.0.0.0 \
    PORT=8742 \
    LOG_HOST=0.0.0.0 \
    LOG_PORT=8743 \
    DATA_DIR=/data
WORKDIR /app
# Layout expected by the server: <root>/pnpm-workspace.yaml, apps/server/dist, apps/web/dist.
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/apps/server/node_modules apps/server/node_modules
COPY apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY pnpm-workspace.yaml ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
# 8742 = panel (HTTP), 8743 = game log receiver (UDP for CS 1.6/CSS, HTTP for CS2)
EXPOSE 8742 8743/tcp 8743/udp
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:8742/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
