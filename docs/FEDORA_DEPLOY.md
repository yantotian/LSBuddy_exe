# LexStudious on Fedora 44 — Production Deployment

This guide makes the application run as a single process on a Fedora server:
the Express server (`server/index.js`) serves both the REST API and the built Vite frontend from `dist/`.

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
sudo chown -R lexstudious:lexstudious /opt/lexstudious
```

From your workstation (PowerShell example shown earlier lives on Windows), sync the whole project excluding
local artefacts:

```bash
rsync -av --exclude node_modules --exclude dist --exclude server/data --exclude '.git' \
  ./ lexstudious@your-server:/opt/lexstudious/app/
```

Then on the server:

```bash
sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && npm install && npm run build'
# Ensure the runtime data directory exists before starting the service
# (systemd's sandboxed mount namespace requires ReadWritePaths to exist).
sudo -u lexstudious mkdir -p /opt/lexstudious/app/server/data /opt/lexstudious/app/server/data/uploads
```

`better-sqlite3` will compile against the installed Node version during `npm install`.

## 3. Configure secrets (server/.env)

```bash
sudo -u lexstudious cp /opt/lexstudious/app/server/.env.example /opt/lexstudious/app/server/.env
sudo -u lexstudious nano /opt/lexstudious/app/server/.env
```

Set at minimum:

```ini
PORT=7777
NODE_ENV=production
JWT_SECRET=<strong-random-string-with-at-least-32-chars>
```

No external export credentials are needed; notes, decks, and library backups are generated and downloaded locally by the browser.

Protect the file:

```bash
sudo chmod 600 /opt/lexstudious/app/server/.env
sudo chown lexstudious:lexstudious /opt/lexstudious/app/server/.env
```

`server/index.js` loads `server/.env` automatically on startup.

## 4. Install the systemd unit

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

The service runs as the unprivileged `lexstudious` user; all SQLite data lives under
`/opt/lexstudious/app/server/data/` (chmod 700 automatically by the directory mode).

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

Create `/etc/nginx/conf.d/lexstudious.conf`:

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
sudo -u lexstudious -H bash -lc 'cd /opt/lexstudious/app && git-or-rsync-update && npm install && npm run build'
sudo systemctl start lexstudious
```

Always back up `server/data/lexstudious.db` first:

```bash
sudo -u lexstudious cp /opt/lexstudious/app/server/data/lexstudious.db \
  /opt/lexstudious/backups/lexstudious-$(date +%F).db
```

## Notes

- Port 7700 is only the Vite **dev** server; in production everything is served on `PORT` (7777 by default) behind Nginx.
- No demo account or sample data is seeded; new registrations start empty.
- Uploaded OCR files and the SQLite database live in `server/data/` and must be backed up as a unit.