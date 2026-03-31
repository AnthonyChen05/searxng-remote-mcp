# ─── Build Stage ──────────────────────────────────────────────────────────────
FROM node:22-slim AS builder

WORKDIR /app

# Install dependencies first (layer-cached unless package.json changes)
COPY package*.json ./
RUN npm ci

# Copy source and compile TypeScript
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ─── Runtime Stage ────────────────────────────────────────────────────────────
FROM node:22-slim AS runtime

WORKDIR /app

# Install curl for the HEALTHCHECK command
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# Create a non-root user to run the process
RUN useradd -m -u 1001 -s /bin/sh mcpuser

# Install production dependencies only
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled output from the build stage
COPY --from=builder /app/dist ./dist

# Switch to non-root user before running
USER mcpuser

EXPOSE 3100

# Health check — queries the /health endpoint every 30 s
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
    CMD curl -sf "http://localhost:${PORT:-3100}/health" | grep -q '"status":"ok"' || exit 1

CMD ["node", "dist/index.js"]
