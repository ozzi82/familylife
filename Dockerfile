# One image definition, three targets: web, worker, migrate (ADR-0008).
# Build context is the repository root.

FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @familylife/web build

# --- web: Next.js standalone server, no database owner credentials ---
FROM node:22-alpine AS web
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# --- worker: background jobs ---
FROM build AS worker
ENV NODE_ENV=production
USER node
CMD ["pnpm", "--filter", "@familylife/worker", "start"]

# --- migrate: one-shot; the only container that receives DATABASE_OWNER_URL ---
FROM build AS migrate
ENV NODE_ENV=production
USER node
CMD ["pnpm", "--filter", "@familylife/database", "db:deploy"]
