# Rift on a server (deploy/README-oracle.md): the frontend is built once and served by the backend (single-port mode).
# Works on x64 and ARM (Oracle's free Ampere VMs). Run it with docker-compose.yml, which adds HTTPS through Caddy.

# ── 1. build the frontend ──────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

# ── 2. the backend, with the tools a coding workspace needs ───────────────────────
FROM node:22-bookworm-slim
# git for the Git panel, python3 for Python projects, bash for the terminal, curl for the Claude Code installer
RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 python3-pip python3-venv bash curl ca-certificates procps less nano openssh-client \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/ ./
COPY --from=client /app/client/dist /app/client/dist
COPY deploy/start.sh /app/start.sh
RUN sed -i 's/\r$//' /app/start.sh && chmod +x /app/start.sh # Windows line endings would break the script

# your projects and Rift's own data (chats, checkpoints, the access token) live in volumes, not in the image
RUN mkdir -p /data/workspace /app/server/.data && chown -R node:node /data /app/server/.data /home/node
USER node

# Claude Code (optional, default on): sign in once with `docker compose exec rift claude auth login`
ARG INSTALL_CLAUDE_CODE=true
RUN if [ "$INSTALL_CLAUDE_CODE" = "true" ]; then curl -fsSL https://claude.ai/install.sh | bash || echo "Claude Code install skipped"; fi
ENV PATH="/home/node/.local/bin:${PATH}"

ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 WORKSPACE=/data/workspace RIFT_SHELL=bash
EXPOSE 4000
# clones WORKSPACE_REPO into an empty workspace (hosts that wipe the disk), sets up git push, then starts Rift
CMD ["/app/start.sh"]
