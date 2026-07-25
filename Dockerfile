# syntax=docker/dockerfile:1

# Node 22+ required: @supabase/supabase-js's realtime client needs native
# WebSocket support that Node 20 and below don't have (we don't use realtime
# features, but the client still initializes it at construction time).

# ---- Build stage: compile src/ + server/ to plain JS ----
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build-server.json ./
COPY src ./src
COPY server ./server
RUN npm run build:server

# ---- Runtime stage: production deps + compiled JS only, no dev tools/source ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist-server ./dist-server
# Static query UI — not TypeScript, tsc doesn't emit it, copied straight from source.
COPY server/public ./dist-server/server/public

EXPOSE 3000
CMD ["node", "dist-server/server/index.js"]
