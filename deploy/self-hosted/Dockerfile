FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_CLERK_PROXY_URL
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY VITE_CLERK_PROXY_URL=$VITE_CLERK_PROXY_URL VITE_ECHO_PRIVATE_BETA=true
RUN pnpm --filter @workspace/api-server run build && pnpm --filter @workspace/echo run build

FROM node:22-bookworm-slim AS api
WORKDIR /app
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app /app
USER node
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node","--enable-source-maps","artifacts/api-server/dist/index.mjs"]

FROM caddy:2-alpine AS web
COPY --from=build /app/artifacts/echo/dist/public /srv
COPY deploy/self-hosted/Caddyfile /etc/caddy/Caddyfile
