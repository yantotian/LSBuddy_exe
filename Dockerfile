# LexStudious - production image (Fedora 44 base)
# Single-process: Express (server/index.js) serves the API + built Vite frontend on PORT (default 7777).
# SQLite, uploads, OCR cache, and JWT secret live in DATA_DIR.
# Default DATA_DIR=/app/server/data; Fedora compose maps host /etc/srv → /data and sets DATA_DIR=/data.
#
# Supabase: the hosted project (GitHub Pages) is left untouched. This image points
# the frontend at the same origin so the Express Supabase-compatible routes
# (/auth/v1, /rest/v1, /storage/v1, /functions/v1) serve auth/data locally.
# Includes Bar Questions module migrations and client-side PDF digest extraction/autofill.

# ---- Stage 1: install all deps + build the frontend ----
FROM fedora:44 AS build

RUN dnf install -y --setopt=install_weak_deps=False nodejs npm python3 make gcc-c++ \
  && dnf clean all

WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
# Same-origin API: supabase-js hits /auth/v1 and /rest/v1 on this container.
# Override VITE_SUPABASE_URL only if you intentionally keep a remote backend.
ARG VITE_SUPABASE_URL=
ENV VITE_SUPABASE_URL=${VITE_SUPABASE_URL}
ARG VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ym7hxT-vTDVlQkwxrVaVuw_F_ZsUzyI
ENV VITE_SUPABASE_PUBLISHABLE_KEY=${VITE_SUPABASE_PUBLISHABLE_KEY}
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
# server/ includes migrations/*.cjs (bar_questions etc.) applied on boot via DATA_DIR
COPY server ./server
COPY scripts ./scripts
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

ENV NODE_ENV=production PORT=7777 HOST=0.0.0.0 TMPDIR=/tmp
# Runtime storage (SQLite, uploads, .jwt-secret). Compose overrides to /data (host /etc/srv).
ENV DATA_DIR=/app/server/data
ENV PUBLIC_SERVER_ORIGIN=http://localhost:7777
ENV JURIS_API_BASE_URL=https://juris.ph/api/v1
ENV JURIS_QDRANT_BASE_URL=https://juris.ph/api/qdrant
ENV TRUST_PROXY=false
ENV AUTH_RATE_LIMIT_MAX=30 AUTH_RATE_LIMIT_WINDOW_MS=900000
ENV APP_VERSION=0.1.0 MINIMUM_CLIENT_VERSION=0.1.0 API_VERSION=1 MAINTENANCE_MODE=false
# Empty = same-origin (browser talks to this process only).
ENV VITE_SUPABASE_URL=

RUN mkdir -p /app/server/data/uploads /data/uploads \
  && groupadd -r lexstudious \
  && useradd -r -g lexstudious -d /app -s /sbin/nologin lexstudious \
  && chown -R lexstudious:lexstudious /app \
  && chmod +x /usr/local/bin/docker-entrypoint.sh

# Default volume (compose bind-mounts host /etc/srv over /data instead).
VOLUME ["/app/server/data"]

USER root

EXPOSE 7777

# Same check as compose healthcheck — uses dataDir from DATA_DIR at runtime.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||7777)+'/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server/index.js"]
