# --- Build stage ---
FROM node:20-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY tsconfig.json ./
COPY src/ ./src/
RUN npm run build

# --- Runtime stage ---
FROM node:20-slim
WORKDIR /app

# Install Python + uvx (needed to spawn klaviyo-mcp-server and other Python sub-MCPs)
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 python3-pip python3-venv curl && \
    curl -LsSf https://astral.sh/uv/install.sh | sh && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

# Make uv/uvx available on PATH
ENV PATH="/root/.local/bin:$PATH"

# Install production dependencies only
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# Copy built output
COPY --from=builder /app/build ./build

# Create data directory for learning volume mount
RUN mkdir -p /data/learning

# Default env vars for Railway deployment
ENV TRANSPORT=http \
    HTTP_PORT=3000 \
    LEARNING_STORAGE_PATH=/data/learning \
    NODE_ENV=production

EXPOSE 3000

CMD ["node", "build/http.js"]
