# syntax=docker/dockerfile:1.7
#
# Multi-Document Intelligence Workbench: one image that serves the API and the built React UI.
#
#   docker compose up --build          -> app on http://localhost:4000
#   docker compose run --rm test       -> run the automated test suite
#
# Stages: deps (install with native build tools) -> build (typecheck + compile)
#         -> test (optional target) / prod-deps (prune) -> runtime (small, non-root)

ARG NODE_VERSION=22

# ---------------------------------------------------------------------------
# 1. deps: install all workspace dependencies (incl. dev) on Linux.
#    Build tools are present in case better-sqlite3 has to compile from source.
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Manifests first so this layer is cached until dependencies change.
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
COPY shared/package.json shared/package.json

# The lockfile was generated on Windows. `npm install` (not `npm ci`) makes sure the
# Linux-specific optional native packages (esbuild, rolldown, TypeScript native) are resolved.
# Retries/timeouts and fewer parallel sockets make installs resilient to flaky networks.
ENV npm_config_fetch_retries=6 \
    npm_config_fetch_retry_mintimeout=20000 \
    npm_config_fetch_retry_maxtimeout=180000 \
    npm_config_fetch_timeout=600000 \
    npm_config_maxsockets=6 \
    npm_config_update_notifier=false
RUN --mount=type=cache,target=/root/.npm \
    npm install --no-audit --no-fund --include=dev

# ---------------------------------------------------------------------------
# 2. build: type-check and compile server + client.
# ---------------------------------------------------------------------------
FROM deps AS build
COPY shared ./shared
COPY server ./server
COPY client ./client
COPY scripts ./scripts
COPY samples ./samples
RUN npm run typecheck \
 && npm run build

# ---------------------------------------------------------------------------
# 3. test (optional target): `docker build --target test .` or `docker compose run --rm test`
# ---------------------------------------------------------------------------
FROM build AS test
ENV NODE_ENV=test
CMD ["npm", "test"]

# ---------------------------------------------------------------------------
# 4. prod-deps: drop dev dependencies, keeping the compiled native modules.
# ---------------------------------------------------------------------------
FROM deps AS prod-deps
RUN npm prune --omit=dev --no-audit --no-fund

# ---------------------------------------------------------------------------
# 5. runtime: minimal image, non-root user, no source code or dev tooling.
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    DATABASE_PATH=/app/server/data/workbench.db \
    LOG_LEVEL=info
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app/package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/shared/package.json ./shared/package.json
COPY --from=build --chown=node:node /app/server/package.json ./server/package.json
COPY --from=build --chown=node:node /app/server/dist ./server/dist
COPY --from=build --chown=node:node /app/client/package.json ./client/package.json
COPY --from=build --chown=node:node /app/client/dist ./client/dist

# Writable data directory for SQLite (mounted as a volume) and the OCR language cache.
RUN mkdir -p /app/server/data && chown -R node:node /app/server
USER node
WORKDIR /app/server

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server/src/index.js"]
