# LexStudious on Fedora 44 — Production Deployment

This guide makes the application run as a single process on a Fedora server:
the Express server (`server/index.js`) serves both the REST API and the built Vite frontend from `dist/`.

**Application storage:** SQLite, uploads, OCR cache, and the JWT secret all live under **`/etc/srv`** on Fedora (set with `DATA_DIR`). Code stays in `/opt/lexstudious/app`.

For the full migration checklist (Supabase preservation, Docker/Podman, verification),
see [FEDORA_MIGRATION.md](FEDORA_MIGRATION.md).

## 1. Install system packages

```bash
sudo dnf upgrade -y
sudo dnf install -y nodejs npm git rsync
# Native module builds (safer when no prebuilt binary is available):
sudo dnf group install -y "Development Tools"
# Optional but recommended reverse proxy for HTTPS:
sudo dnf install -y nginx
```

Verify:

```bash
node --version   # >= 20
npm --version    # >= 10
```

## 2. Upload the application

On the server:

```bash
sudo useradd --system --create-home --home-dir /opt/lexstudious --shell /sbin/nologin lexstudious
sudo mkdir -p /opt/lexstudious/app /opt/lexstudious/backups
# Runtime storage (SQLite, uploads, JWT secret) lives under /etc/srv
sudo mkdir -p /etc/srv/uploads
sudo chown -R lexstudious:lexstudious /opt/lexstudious
sudo chown -R lexstudious:lexstudious /etc/srv
sudo chmod 700 /etc/srv
```

From your workstation (PowerShell example shown earlier lives on Windows), sync the whole project excluding
local artefacts:

```bash
rsync -av --exclude node_modules --exclude dist --exclude server/data --exclude '.git' \
  ./ lexstudious@your-server:/opt/lexstudious/app/
```

Then on the server:

```bash
sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && npm install'
# Bind the UI to this host only (Supabase-compatible local API on same origin).
# Leave VITE_SUPABASE_URL empty so the browser never calls *.supabase.co from Fedora.
sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && VITE_SUPABASE_URL= npm run build'
# Storage under /etc/srv (systemd's sandboxed mount namespace requires ReadWritePaths to exist).
sudo -u lexstudious mkdir -p /etc/srv/uploads
```

`better-sqlite3` will compile against the installed Node version during `npm install`.

**Supabase note:** hosted Supabase (GitHub Pages) is not modified. On Fedora the app uses
`server/supabaseCompat.js` (`/auth/v1`, `/rest/v1`, `/storage/v1`, `/functions/v1`) with local JWT + SQLite.

## 3. Configure secrets and storage (server/.env)

```bash
sudo -u lexstudious cp /opt/lexstudious/app/server/.env.example /opt/lexstudious/app/server/.env
sudo -u lexstudious nano /opt/lexstudious/app/server/.env
```

Set at minimum:

```ini
PORT=7777
NODE_ENV=production
JWT_SECRET=<strong-random-string-with-at-least-32-chars>
# All application data (SQLite DB, uploads, OCR cache, .jwt-secret)
DATA_DIR=/etc/srv
```

Layout under `DATA_DIR=/etc/srv`:

| Path | Contents |
| --- | --- |
| `/etc/srv/lexstudious.db` | SQLite database |
| `/etc/srv/uploads/` | Object storage (`study_attachments`, `avatars`, `documents`, …) |
| `/etc/srv/.jwt-secret` | Auto-generated when `JWT_SECRET` is unset |
| OCR / Tesseract cache | Written under `DATA_DIR` as needed |

No external export credentials are needed; notes, decks, and library backups are generated and downloaded locally by the browser.

Protect the file:

```bash
sudo chmod 600 /opt/lexstudious/app/server/.env
sudo chown lexstudious:lexstudious /opt/lexstudious/app/server/.env
```

`server/index.js` loads `server/.env` automatically on startup.

## 4. Install the systemd unit

The unit already sets `DATA_DIR=/etc/srv` and allows writes only under `/etc/srv` (and the app tree).

```bash
sudo cp /opt/lexstudious/app/deploy/lexstudious.service /etc/systemd/system/lexstudious.service
sudo systemctl daemon-reload
sudo systemctl enable --now lexstudious
sudo systemctl status lexstudious
```

Logs:

```bash
sudo journalctl -u lexstudious -f
```

The service runs as the unprivileged `lexstudious` user. SQLite and uploads live under
`/etc/srv/` (`chmod 700` on the directory).

## 5. Firewall (Fedora / firewalld)

```bash
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --permanent --add-service=https
sudo firewall-cmd --reload
```

If you expose the app directly without a proxy, also open the backend port (not recommended):

```bash
sudo firewall-cmd --permanent --add-port=7777/tcp
sudo firewall-cmd --reload
```

## 6. Nginx reverse proxy (recommended)

Create `/etc/nginx/conf.d/lexstudious.conf` (or copy `deploy/nginx/lexstudious.conf`):

```nginx
server {
    listen 80;
    server_name lexstudious.example.com;

    location / {
        proxy_pass http://127.0.0.1:7777;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    client_max_body_size 30m;   # OCR uploads (multer 25MiB + multipart overhead)
}
```

```bash
sudo nginx -t
sudo systemctl enable --now nginx
```

SELinux note — if `nginx` cannot reach `127.0.0.1:7777`, allow it:

```bash
sudo setsebool -P httpd_can_network_connect 1
```

For HTTPS, run your preferred certificate provider (e.g. `certbot --nginx`) and add the TLS block.

## 7. Create the super admin

```bash
sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && npm run create:admin -- admin "YourStrongPass123!" "Registrar Office"'
```

Then open the site and sign in with username `admin`.

## 8. Updating

```bash
sudo systemctl stop lexstudious
sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && git-or-rsync-update && npm install && VITE_SUPABASE_URL= npm run build'
sudo systemctl start lexstudious
```

Always back up the database under `/etc/srv` first:

```bash
sudo -u lexstudious cp /etc/srv/lexstudious.db \
  /opt/lexstudious/backups/lexstudious-$(date +%F).db
```

Or back up the whole storage unit (DB + uploads + secret):

```bash
sudo -u lexstudious rsync -a /etc/srv/ /opt/lexstudious/backups/etc-srv-$(date +%F)/
```

## Docker / Podman (Fedora 44)

Host storage is bind-mounted to `/etc/srv` and exposed in-container as `DATA_DIR=/data`:

```bash
# On the Fedora host (same layout as bare metal)
sudo mkdir -p /etc/srv/uploads
sudo chown -R 1000:1000 /etc/srv   # or match PUID/PGID used by compose
docker compose up -d --build
# image base is fedora:44; VITE_SUPABASE_URL is empty at build time
curl -fsS http://127.0.0.1:7777/api/health
docker inspect lexstudious --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}'
# expect: /etc/srv -> /data
```

Backups still use `/etc/srv` on the host (same paths as bare metal).

## Notes

- Port 7700 is only the Vite **dev** server; in production everything is served on `PORT` (7777 by default) behind Nginx.
- No demo account or sample data is seeded; new registrations start empty.
- Uploaded OCR files and the SQLite database live under **`/etc/srv`** (`DATA_DIR`) and must be backed up as a unit.
- Hosted Supabase remains the backend for GitHub Pages; Fedora never writes to that project.
- Default `DATA_DIR` (when unset) is still `server/data/` for local development only.
