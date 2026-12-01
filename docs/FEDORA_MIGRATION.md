# Migrating LexStudious to Fedora Server 44

This guide moves the application to a **Fedora Server 44** host with **zero changes to the hosted Supabase project** (`cgctdenofvpluamhfqjv`).

| Surface | What happens |
| --- | --- |
| **GitHub Pages** | Continues to build with `VITE_SUPABASE_URL=https://…supabase.co` — Supabase Auth/Postgres/Storage stay as they are today. |
| **Fedora Server 44** | Single-process Express + SQLite. The frontend is built with an empty `VITE_SUPABASE_URL` (same origin). Express serves a **Supabase-compatible API** (`/auth/v1`, `/rest/v1`, `/storage/v1`, `/functions/v1`, `/roles`) so the existing `@supabase/supabase-js` client works without code changes. |

**Storage on Fedora:** all runtime data (SQLite DB, uploads, OCR cache, JWT secret file) is stored under **`/etc/srv`** via the `DATA_DIR` environment variable. Application code remains in `/opt/lexstudious/app`.

Nothing under `supabase/` is deleted or rewritten. Migrations and the linked cloud project remain valid for the Pages deployment.

---

## 1. Prerequisites (Fedora Server 44)

```bash
sudo dnf upgrade -y
sudo dnf install -y nodejs npm git rsync
sudo dnf group install -y "Development Tools"   # better-sqlite3 native build
# Optional reverse proxy
sudo dnf install -y nginx
# Container path (alternative to bare metal)
sudo dnf install -y podman docker-compose   # or moby-engine + docker-compose
```

Verify:

```bash
node --version    # ≥ 20 (Fedora 44 ships a current Node)
npm --version
```

Firewall (only when serving beyond localhost):

```bash
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --reload
```

SELinux + nginx reverse proxy:

```bash
sudo setsebool -P httpd_can_network_connect 1
```

---

## 2. Choose a deployment path

### Option A — Bare metal (systemd) — recommended for a single VM

1. **Create the service user, app tree, and storage under `/etc/srv`**

   ```bash
   sudo useradd --system --create-home --home-dir /opt/lexstudious --shell /sbin/nologin lexstudious
   sudo mkdir -p /opt/lexstudious/app /opt/lexstudious/backups
   # Application storage (SQLite, uploads, .jwt-secret) lives under /etc/srv
   sudo mkdir -p /etc/srv/uploads
   sudo chown -R lexstudious:lexstudious /opt/lexstudious
   sudo chown -R lexstudious:lexstudious /etc/srv
   sudo chmod 700 /etc/srv
   ```

2. **Sync the project** (from your workstation)

   ```bash
   rsync -av --exclude node_modules --exclude dist --exclude server/data --exclude '.git' \
     ./ lexstudious@your-server:/opt/lexstudious/app/
   ```

3. **Install, build, and bind the UI to same-origin**

   ```bash
   sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && npm install'
   # Critical: empty VITE_SUPABASE_URL → browser talks only to this host
   sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && VITE_SUPABASE_URL= npm run build'
   sudo -u lexstudious mkdir -p /etc/srv/uploads
   ```

4. **Secrets and storage path**

   ```bash
   sudo -u lexstudious cp /opt/lexstudious/app/server/.env.example /opt/lexstudious/app/server/.env
   sudo -u lexstudious nano /opt/lexstudious/app/server/.env
   # Set at least:
   #   PORT=7777
   #   NODE_ENV=production
   #   JWT_SECRET=<32+ random characters>
   #   DATA_DIR=/etc/srv
   sudo chmod 600 /opt/lexstudious/app/server/.env
   sudo chown lexstudious:lexstudious /opt/lexstudious/app/server/.env
   ```

   Under `DATA_DIR=/etc/srv`:

   | Path | Contents |
   | --- | --- |
   | `/etc/srv/lexstudious.db` | SQLite database |
   | `/etc/srv/uploads/` | Uploaded files (study attachments, avatars, documents) |
   | `/etc/srv/.jwt-secret` | Auto-generated when `JWT_SECRET` is unset |
   | OCR / Tesseract cache | Written under `DATA_DIR` as needed |

5. **systemd**

   The unit in `deploy/lexstudious.service` sets `Environment=DATA_DIR=/etc/srv` and `ReadWritePaths=/etc/srv /opt/lexstudious` so the sandboxed service can write storage without granting full filesystem access.

   ```bash
   sudo cp /opt/lexstudious/app/deploy/lexstudious.service /etc/systemd/system/lexstudious.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now lexstudious
   sudo systemctl status lexstudious
   sudo journalctl -u lexstudious -f
   ```

6. **Nginx** (copy `deploy/nginx/lexstudious.conf` → `/etc/nginx/conf.d/lexstudious.conf`, set `server_name`, then)

   ```bash
   sudo nginx -t && sudo systemctl enable --now nginx
   ```

7. **Super admin**

   ```bash
   sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && npm run create:admin -- admin "YourStrongPass123!" "Registrar Office"'
   ```

### Option B — Docker / Podman on Fedora 44

The `Dockerfile` already uses `FROM fedora:44` (build + runtime). It sets `VITE_SUPABASE_URL=` at build time so the UI targets the container itself.

**Host storage:** compose bind-mounts **`/etc/srv`** into the container at `/data` and sets `DATA_DIR=/data`. On the host you still back up and manage files under `/etc/srv`.

```bash
# On the Fedora host
git clone <repo> /opt/lexstudious-src && cd /opt/lexstudious-src
sudo mkdir -p /etc/srv/uploads
# Match PUID/PGID in .env if you set them (default image user is root/entrypoint-managed)
docker compose up -d --build
# or: podman-compose up -d --build   /   podman build -t lexstudious:latest .
curl -fsS http://127.0.0.1:7777/api/health
# Confirm the bind mount:
docker inspect lexstudious --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}'
# expect: /etc/srv -> /data
```

Compose binds `127.0.0.1:7777` only — put nginx/Caddy in front for public HTTPS (see `deploy/`).

Create the admin inside the container:

```bash
docker exec -it lexstudious node server/create-admin.mjs admin 'YourStrongPass123!' 'Registrar Office'
```

---

## 3. How Supabase is preserved (not disrupted)

1. **No cloud mutations** — this migration does not run `supabase db push`, does not rotate keys, and does not change `supabase/config.jsonc` or `supabase/migrations/*`.
2. **Pages workflow unchanged** — `.github/workflows/deploy-pages.yml` still injects the hosted URL and publishable key at build time.
3. **Local compatibility layer** — `server/supabaseCompat.js` mirrors the subset of GoTrue/PostgREST/Storage/Functions the app uses, backed by SQLite and local JWTs. It is mounted only on the Fedora host process.
4. **Same npm package** — `@supabase/supabase-js` stays in `package.json`; only the base URL differs per environment.

| Environment | `VITE_SUPABASE_URL` | Backend | Storage |
| --- | --- | --- | --- |
| GitHub Pages | `https://cgctdenofvpluamhfqjv.supabase.co` | Hosted Supabase | Hosted Supabase Storage |
| Fedora bare metal | `` (empty → same origin) | Express + SQLite | `/etc/srv` (`DATA_DIR`) |
| Fedora Docker/Podman | `` (empty → same origin) | Express + SQLite | Host `/etc/srv` → container `/data` |

---

## 4. What changed for Fedora 44 compatibility

| Area | Change |
| --- | --- |
| `Dockerfile` | Multi-stage **fedora:44**; build-arg `VITE_SUPABASE_URL` (default empty); runtime packages (`nodejs`, `tini`, `shadow-utils`, `util-linux`). |
| `docker-compose.yml` | Bind-mounts host **`/etc/srv`** → container `/data`; sets `DATA_DIR=/data`. |
| `deploy/lexstudious.service` | Sets `DATA_DIR=/etc/srv`; `ReadWritePaths=/etc/srv /opt/lexstudious`; creates `/etc/srv` on start. |
| `server/supabaseCompat.js` | New: `/auth/v1/*`, `/rest/v1/rpc/*`, `/rest/v1` tables, `/storage/v1/object/*`, `/functions/v1/*`, `/roles`. |
| `server/index.js` | Mounts the compat router (native `/api/*` routes unchanged). |
| `server/db.js` / `routes.js` | Parent embeds (`subjects(subject_name,…)`) and `roles.modules` for the admin UI. |
| `src/db/client.ts` | Base URL defaults to same-origin when env vars are unset (Pages still passes explicit URL). |
| Docs | This file + updates to `docs/FEDORA_DEPLOY.md`. |

`DATA_DIR` is already honored by `server/db.js`, `server/auth.js`, `server/storage.js`, `server/functions.js`, and `server/index.js`. When unset, development falls back to `server/data/`.

---

## 5. Verify the migration

```bash
# Storage is on /etc/srv (bare metal) or /data → host /etc/srv (Docker)
sudo ls -la /etc/srv
# Expect: lexstudious.db, uploads/, optionally .jwt-secret

# Health
curl -fsS http://127.0.0.1:7777/api/health

# Compat auth (after create:admin or a registered+approved user)
curl -sS -X POST 'http://127.0.0.1:7777/auth/v1/token?grant_type=password' \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin","password":"YourStrongPass123!"}'

# Compat tables (use access_token from the login response)
curl -sS 'http://127.0.0.1:7777/rest/v1/subjects?select=*&limit=1' \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

In the browser: open the site, sign in, open Dashboard (RPC `get_dashboard_stats`), Administration, and Role Management.

GitHub Pages: push to `main` and confirm the Pages build still sets the Supabase env vars (Supabase project untouched).

---

## 6. Backups and updates

```bash
# SQLite + uploads + JWT secret live under /etc/srv (DATA_DIR)
sudo -u lexstudious cp /etc/srv/lexstudious.db \
  /opt/lexstudious/backups/lexstudious-$(date +%F).db

# Full storage snapshot (recommended)
sudo -u lexstudious rsync -a /etc/srv/ /opt/lexstudious/backups/etc-srv-$(date +%F)/
```

Update cycle:

```bash
sudo systemctl stop lexstudious
# rsync new code…
sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && npm install && VITE_SUPABASE_URL= npm run build'
sudo systemctl start lexstudious
```

Code updates do not touch `/etc/srv`. Only replace the app tree under `/opt/lexstudious/app`.

---

## 7. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Browser still calls `*.supabase.co` on the server | Rebuild with `VITE_SUPABASE_URL=` (empty). Confirm `grep -R supabase.co dist/assets/*.js` is empty of your project ref. |
| 401 on `/rest/v1/…` | Token missing/expired; sign in again via `/auth/v1/token`. |
| 403 “pending approval” | Approve the user in Administration (or `create:admin`). |
| `better-sqlite3` build fails | Install `Development Tools` / `python3 make gcc-c++`. |
| Permission denied writing DB/uploads | Ensure `/etc/srv` is owned by `lexstudious` (`chown -R lexstudious:lexstudious /etc/srv`, `chmod 700`). Check `DATA_DIR` in `.env` and the systemd unit. |
| systemd starts but cannot write | `ReadWritePaths` must include `/etc/srv`; path must exist before start (`ExecStartPre` creates it). |
| Data appears after restart under `server/data` | `DATA_DIR` not set in the environment the process sees. Set it in `server/.env` and/or `deploy/lexstudious.service`. |
| nginx 502 | App not listening on `127.0.0.1:7777`; check `journalctl -u lexstudious`. |
| SELinux denials for nginx | `sudo setsebool -P httpd_can_network_connect 1`. |
| Pages build broken | Ensure workflow still exports `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. |

---

## 8. Rollback

- **Fedora host:** stop the unit / container; **`/etc/srv`** is the authoritative data volume. No Supabase state was modified, so Pages continues on the cloud project.
- **Supabase project:** untouched — no rollback required.

---

## Related files

- [docs/FEDORA_DEPLOY.md](FEDORA_DEPLOY.md) — detailed bare-metal runbook  
- [deploy/lexstudious.service](../deploy/lexstudious.service) — systemd unit (`DATA_DIR=/etc/srv`)  
- [deploy/nginx/lexstudious.conf](../deploy/nginx/lexstudious.conf) — reverse proxy  
- [Dockerfile](../Dockerfile) / [docker-compose.yml](../docker-compose.yml) — Fedora 44 container image (host `/etc/srv` → `/data`)  
- [server/supabaseCompat.js](../server/supabaseCompat.js) — local Supabase-compatible API  
