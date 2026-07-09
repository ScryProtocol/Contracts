# syntax=docker/dockerfile:1
# SCP hub — the only long-running service in this package.
# Build from x402s/:  docker build -t scp-hub .
# Run:                docker run --env-file .env -p 4021:4021 -v scp-data:/data scp-hub

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Hub runtime needs only the production deps (ethers, ajv).
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4021 \
    STORE_PATH=/data/store.json
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY docs/schemas ./docs/schemas
COPY node/scp-common ./node/scp-common
COPY node/scp-hub ./node/scp-hub
# Ledger lives on a volume; the app itself stays read-only to the node user.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4021
# Mirrors the load-balancer probe: /healthz never consumes rate-limit budget.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||4021)+'/healthz',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node", "node/scp-hub/server.js"]
