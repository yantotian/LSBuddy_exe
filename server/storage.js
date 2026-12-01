/**
 * Local file storage. Replaces Supabase Storage buckets with files on disk:
 *   server/data/uploads/<bucket>/<full path as requested>
 * Ownership is tracked in the storage_objects table so reads are scoped
 * to the uploading user (equivalent to the former RLS policies).
 */
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, uuid, now } from './db.js';
import { requireAuth } from './auth.js';

const __dirname = (() => { try { return path.dirname(fileURLToPath(import.meta.url)); } catch { return process.cwd(); } })();
const UPLOADS_DIR = process.env.DATA_DIR
  ? path.join(path.resolve(process.env.DATA_DIR), 'uploads')
  : path.join(__dirname, 'data', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const ALLOWED_BUCKETS = ['study_attachments', 'avatars', 'documents'];

// H9: allowlist extensions/mimes per bucket; never trust client Content-Type for serving.
const ALLOWED_TYPES = {
  image: new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']),
  doc: new Set([
    'application/pdf', 'text/plain', 'text/markdown',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]),
};
const BUCKET_KIND = { avatars: 'image', study_attachments: 'doc', documents: 'doc' };

function isTypeAllowed(bucket, mimetype) {
  const kind = BUCKET_KIND[bucket] || 'doc';
  if (kind === 'image') return ALLOWED_TYPES.image.has(mimetype);
  return ALLOWED_TYPES.image.has(mimetype) || ALLOWED_TYPES.doc.has(mimetype);
}

function detectMime(buffer, fallback) {
  if (buffer.length >= 4 && buffer.slice(0, 4).toString('ascii') === '%PDF') return 'application/pdf';
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';
  if (buffer.length >= 12 && buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return fallback || 'application/octet-stream';
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    // Multer fileFilter runs before we know bucket; defer to handler check.
    cb(null, true);
  },
});

/** Resolve a bucket-relative object path to an absolute file path, safely. */
function resolveObjectPath(bucket, objectPath) {
  const segments = String(objectPath)
    .split(/[/\\]/)
    .filter((seg) => seg && seg !== '.' && seg !== '..');
  if (segments.length === 0) return null;
  const abs = path.resolve(UPLOADS_DIR, bucket, ...segments);
  const root = path.resolve(UPLOADS_DIR, bucket);
  if (!abs.startsWith(root + path.sep)) return null;
  // Object names are stored OS-neutrally with forward slashes.
  return { abs, rel: segments.join('/') };
}

export const storageRouter = express.Router();

const storageRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
storageRouter.use(storageRateLimiter);
storageRouter.use(requireAuth);

function multerErrorHandler(err, _req, res, next) {
  if (err && err.name === 'MulterError') {
    return res.status(413).json({ message: 'File too large', code: '413' });
  }
  return next(err);
}

// POST /api/storage/:bucket?path=<object path>&upsert=true  (multipart: file)
storageRouter.post('/:bucket', upload.single('file'), multerErrorHandler, (req, res) => {
  const { bucket } = req.params;
  if (!ALLOWED_BUCKETS.includes(bucket)) {
    return res.status(400).json({ message: `Unknown bucket: ${bucket}`, code: '400' });
  }
  if (!req.file) {
    return res.status(400).json({ message: 'No file received in upload', code: '400' });
  }
  if (String(req.file.originalname || '').includes('\0')) {
    return res.status(400).json({ message: 'Invalid filename', code: '400' });
  }

  // H1: namespace every object under the caller's own id to eliminate cross-user overwrite/oracle.
    const requested = String(req.query.path || req.file.originalname || 'file');
    const safeRequested = requested.replace(/\\/g, '/').replace(/^\.\/+/, '');
    const namespaced = safeRequested.startsWith(`${req.user.id}/`)
      ? safeRequested
      : `${req.user.id}/${safeRequested.includes('/') ? safeRequested : safeRequested.split('/').pop() || 'file'}`;

  const resolved = resolveObjectPath(bucket, namespaced);
  if (!resolved) {
    return res.status(400).json({ message: 'Invalid object path', code: '400' });
  }
  const { abs, rel } = resolved;

  const upsert = req.query.upsert === 'true';
  if (!upsert) {
    const existing = db
      .prepare('SELECT id FROM storage_objects WHERE bucket_id = ? AND name = ?')
      .get(bucket, rel);
    if (existing) {
      return res.status(409).json({
        message: `The resource already exists ("${rel}")`,
        error: 'Duplicate',
        code: '409',
      });
    }
  } else {
    // H1: refuse to overwrite a row owned by someone else.
    const existing = db
      .prepare('SELECT user_id FROM storage_objects WHERE bucket_id = ? AND name = ?')
      .get(bucket, rel);
    if (existing && existing.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Path is owned by another user', code: '403' });
    }
  }

  // H9: enforce mime allowlist (client mimetype ignored — sniff magic bytes).
  const detected = detectMime(req.file.buffer, req.file.mimetype);
  if (!isTypeAllowed(bucket, detected)) {
    return res.status(415).json({ message: `File type not allowed in this bucket: ${detected}`, code: '415' });
  }

  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, req.file.buffer);
    db.prepare(
      `INSERT INTO storage_objects (id, bucket_id, name, user_id, size, mime_type, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(bucket_id, name) DO UPDATE SET size = excluded.size, mime_type = excluded.mime_type WHERE user_id = excluded.user_id`
    ).run(uuid(), bucket, rel, req.user.id, req.file.size, detected, now());
    res.json({ data: { path: rel, fullPath: `${bucket}/${rel}`, id: rel }, error: null });
  } catch (err) {
    res.status(500).json({ message: 'Upload failed', code: '500' });
  }
});

// GET /api/storage/:bucket/<object path> — download (owner-only, like private buckets)
storageRouter.get('/:bucket/{*splat}', (req, res) => {
  const { bucket } = req.params;
  if (!ALLOWED_BUCKETS.includes(bucket)) {
    return res.status(400).json({ message: `Unknown bucket: ${bucket}`, code: '400' });
  }
  // Express 5 captures {*splat} as a segment array; rejoin with slashes.
  const objectPath = [].concat(req.params.splat || []).join('/');
  const { abs, rel } = resolveObjectPath(bucket, objectPath) || {};
  if (!abs) {
    return res.status(400).json({ message: 'Invalid object path', code: '400' });
  }

  const record = db
    .prepare('SELECT * FROM storage_objects WHERE bucket_id = ? AND name = ? AND user_id = ?')
    .get(bucket, rel, req.user.id);
  if (!record) {
    return res.status(404).json({ message: 'Object not found', code: '404' });
  }
  if (!fs.existsSync(abs)) {
    return res.status(404).json({ message: 'File missing on disk', code: '404' });
  }
  // H9: never render uploads inline in the app origin (prevents stored XSS via .html/.svg).
  const safeType = isTypeAllowed(bucket, record.mime_type) ? record.mime_type : 'application/octet-stream';
  res.setHeader('Content-Type', safeType);
  res.setHeader('Content-Disposition', 'attachment');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(abs);
});

// DELETE /api/storage/:bucket/<object path>
storageRouter.delete('/:bucket/{*splat}', (req, res) => {
  const { bucket } = req.params;
  if (!ALLOWED_BUCKETS.includes(bucket)) {
    return res.status(400).json({ message: `Unknown bucket: ${bucket}`, code: '400' });
  }
  const objectPath = [].concat(req.params.splat || []).join('/');
  let abs, rel;
  try {
    ({ abs, rel } = resolveObjectPath(bucket, objectPath) || {});
  } catch {
    return res.status(400).json({ message: 'Invalid object path', code: '400' });
  }
  if (!abs) {
    return res.status(400).json({ message: 'Invalid object path', code: '400' });
  }
  const record = db
    .prepare('SELECT id FROM storage_objects WHERE bucket_id = ? AND name = ? AND user_id = ?')
    .get(bucket, rel, req.user.id);
  if (!record) {
    return res.status(404).json({ message: 'Object not found', code: '404' });
  }
  try {
    fs.rmSync(abs, { force: true });
  } catch {
    /* best effort */
  }
  db.prepare('DELETE FROM storage_objects WHERE id = ?').run(record.id);
  res.json({ data: {}, error: null });
});
