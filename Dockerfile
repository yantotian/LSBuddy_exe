# LexStudious - production image (Fedora 44 base)
# Single-process: Express (server/index.js) serves the API + built Vite frontend on PORT (default 7777).
# SQLite data, uploads, and JWT secret live in server/data - mount a volume on it.

# ---- Stage 1: install all deps + build the frontend ----
FROM fedora:44 AS build

RUN dnf install -y --setopt=install_weak_deps=False nodejs npm python3 make gcc-c++ \
  && dnf clean all

WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# ---- Stage 2: production runtime ----
FROM fedora:44 AS runtime

RUN dnf install -y --setopt=install_weak_deps=False nodejs npm util-linux tini shadow-utils \
  && dnf clean all

WORKDIR /app
COPY package*.json ./
COPY --from=build /app/node_modules ./node_modules
RUN npm prune --omit=dev --no-audit --no-fund \
  && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY server ./server
COPY scripts ./scripts
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

ENV NODE_ENV=production PORT=7777 HOST=0.0.0.0 TMPDIR=/tmp
ENV PUBLIC_SERVER_ORIGIN=http://localhost:7777
ENV JURIS_API_BASE_URL=https://juris.ph/api/v1
ENV JURIS_QDRANT_BASE_URL=https://juris.ph/api/qdrant
ENV TRUST_PROXY=false
ENV AUTH_RATE_LIMIT_MAX=30 AUTH_RATE_LIMIT_WINDOW_MS=900000
ENV APP_VERSION=0.1.0 MINIMUM_CLIENT_VERSION=0.1.0 API_VERSION=1 MAINTENANCE_MODE=false

RUN mkdir -p server/data/uploads \
  && groupadd -r lexstudious && useradd -r -g lexstudious -d /app -s /sbin/nologin lexstudious \
  && chown -R lexstudious:lexstudious /app \
  && chmod +x /usr/local/bin/docker-entrypoint.sh
VOLUME ["/app/server/data"]

USER root

EXPOSE 7777

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||7777)+'/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server/index.js"]
