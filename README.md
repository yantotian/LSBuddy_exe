# LexStudious PH

Philippine law-study assistant (case digests, study notes, flashcards, tasks, examinations, legal citations) — built with Vite + React + TypeScript and **its own backend**: Express + SQLite.

This project no longer uses Supabase, the Miaoda/MeDo platform, or any external gateway. Auth, database, file storage, OCR and exports are all served by `server/` or generated locally in the browser.

## Architecture

```
├── server/               Own backend (Express API, port 7777)
│   ├── index.js          Entry point — mounts all routes
│   ├── db.js             SQLite layer + migration runner
│   ├── migrations/       Versioned schema migrations (*.cjs)
│   ├── auth.js           Email+password auth (bcrypt + JWT) — replaces Supabase Auth
│   ├── routes.js         Generic row-level-secured tables API — replaces PostgREST/RLS
│   ├── storage.js        File uploads on disk — replaces Supabase Storage
│   ├── functions.js      Local OCR (tesseract.js)
│   └── .env.example      Server configuration template
├── src/db/client.ts      Frontend data client — replaces @supabase/supabase-js
├── src/                  React app (pages, components, hooks)
└── server/data/          Default SQLite + uploads (dev; override with DATA_DIR)
```

Every data row is scoped to the signed-in user — equivalent protection to the former row-level-security policies.

## Getting started

Requirements: Node.js ≥ 20, npm ≥ 10.

```bash
npm install
npm run dev
```

`npm run dev` starts both processes:

- **API server** — http://localhost:7777 (SQLite at `server/data/lexstudious.db`)
- **Frontend** — http://localhost:7700 (Vite proxies `/api` to the server)

Open the app, register a law-student account, and everything is stored locally.

Useful scripts:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run server + frontend together |
| `npm run server` | Run only the backend |
| `npm run create:admin` | Create or upgrade a super admin account |
| `npm run build` | Production frontend build |
| `npm run test` | Unit tests |

## Super administrator

Regular accounts can use every study module with their own data. A **super admin**:

- Sees an extra **Administration** module (user directory with record counts, promote/demote, delete user together with all attached data),
- Reads and searches **all users' records** anywhere in the app,
- Bypasses per-user row scoping on the API.

Create it with the bundled CLI (interactive if you leave the arguments out):

```bash
npm run create:admin -- admin@yourschool.ph "S3cure!Password" "Registrar Office"
# or: node server/create-admin.mjs
```

Already-registered accounts can be upgraded with the same command. There is **no demo/guest login** in the app.

## Own backend API

Base URL: `/api` (proxied by Vite in development).

### Auth (bcrypt-password + JWT)

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/auth/register` | Account + profile creation |
| POST | `/api/auth/login` | Email + password sign in |
| POST | `/api/auth/anonymous` | Guest session (demo fallback) |
| GET | `/api/auth/me` | Validate a session token |

### Tables (user-scoped CRUD)

`profiles, subjects, case_digests, case_digest_issues, case_digest_authorities, study_notes, study_tasks, examinations, legal_citations, study_documents, flashcards, bar_questions`

```
GET    /api/:table?eq_col=value&in_col=a,b&ilike_col=w%25card&or=col:ilike:%25term%25&order=col&ascending=false&limit=5&single=true&count=exact&head=true
POST   /api/:table            insert one or many rows
PATCH  /api/:table?eq_id=...  update filtered rows
DELETE /api/:table?eq_id=...  delete filtered rows
```

Child rows (`case_digest_issues`, `case_digest_authorities`) are automatically verified against their parent digest's owner. Embedded reads like `select('*, case_digest_issues(*), case_digest_authorities(*)')` are supported.

### Storage

```
POST   /api/storage/<bucket>?path=<object path>&upsert=true   (multipart file)
GET    /api/storage/<bucket>/<object path>                    owner-only download
DELETE /api/storage/<bucket>/<object path>
```

Buckets: `study_attachments`, `avatars`, `documents`. Files live under `DATA_DIR/uploads/` (default `server/data/uploads/`).

### Functions

- `POST /api/functions/ocr-parse-image` — **local OCR via tesseract.js**, no external service and no API key. Accepts `{ base64Image }` or `{ imageUrl }` (images only; PDFs should be screenshotted).

### Local exports (no account required)

- Study notes download as Markdown (`.md`).
- Bar-review decks download as a self-contained HTML presentation that opens in any browser and prints to PDF.
- The study library downloads a complete Markdown backup of case digests, resources, and the legal citation catalog.

## Data & backups

Paths below use the default `DATA_DIR` (`server/data/`). On Fedora production, `DATA_DIR=/etc/srv` (see docs).

- Database: `$DATA_DIR/lexstudious.db` (SQLite). Copy this file to back up everything, or use Settings → *Erase all data* for a reset.
- Uploaded attachments: `$DATA_DIR/uploads/`.
- Sessions are signed with `JWT_SECRET` (auto-generated at `$DATA_DIR/.jwt-secret` when unset).

## Migrated from

Previously this project was generated by Miaoda and used Supabase (auth/Postgres/storage) plus MeDo gateways for OCR, Google Drive backup and Google Slides. All of those were removed and replaced by the local backend and local file exports above; `supabase/`, `.skills/`, `.rules/` and the miaoda packages are gone.

## Fedora 44 deployment

Production deployment instructions (single-process Express + built frontend, systemd, nginx, firewall, SELinux notes) live in [docs/FEDORA_DEPLOY.md](docs/FEDORA_DEPLOY.md).
A ready-to-install unit file is provided in [deploy/lexstudious.service](deploy/lexstudious.service).

**Application storage on Fedora:** set `DATA_DIR=/etc/srv`. SQLite, uploads, OCR cache, and the JWT secret live under `/etc/srv` (code stays in `/opt/lexstudious/app`). Docker/Podman bind-mounts host `/etc/srv` → container `/data`.

Full migration guide (Fedora Server 44 + keeping hosted Supabase for GitHub Pages): [docs/FEDORA_MIGRATION.md](docs/FEDORA_MIGRATION.md).

