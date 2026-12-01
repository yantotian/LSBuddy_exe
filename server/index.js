/**
 * LexStudious server — Express + SQLite.
 * Replaces the Supabase platform: auth, database, storage and functions
 * are all served locally from this process (default port 7777).
 */
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authRouter, ensureDefaultStudent } from './auth.js';
import { tablesRouter } from './routes.js';
import { storageRouter } from './storage.js';
import { functionsRouter } from './functions.js';
import { jurisRouter } from './juris.js';
import { qdrantRouter } from './qdrant.js';
import { db } from './db.js';
import fs from 'node:fs';
import { systemRouter } from './system.js';
import { supabaseCompatRouter } from './supabaseCompat.js';

const __dirname = (() => { try { return path.dirname(fileURLToPath(import.meta.url)); } catch { return process.cwd(); } })();
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
if (process.env.LEXSTUDIOUS_DEFAULT_ACCOUNT === '1') ensureDefaultStudent();

// server/.env is loaded by server/loadEnv.js (imported via db.js/juris.js)
// before any router reads process.env at import time.

const PORT = Number(process.env.PORT || 7777);
const HOST = process.env.HOST || '127.0.0.1';

function rateLimiter({ windowMs, max }) {
  // H10: key by IP only (URL-varying must not give a fresh bucket). Bounded map.
  const hits = new Map();
  const MAX_KEYS = 5000;
  const now = () => Date.now();
  setInterval(() => {
    const cutoff = now() - windowMs;
    for (const [key, times] of hits.entries()) {
      const kept = times.filter((t) => t > cutoff);
      if (kept.length === 0) hits.delete(key);
      else hits.set(key, kept);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    if (hits.size >= MAX_KEYS && !hits.has(key)) {
      return res.status(429).json({ message: 'Too many requests, please try again later', code: '429' });
    }
    const cutoff = now() - windowMs;
    const times = (hits.get(key) || []).filter((t) => t > cutoff);
    times.push(now());
    hits.set(key, times);
    if (times.length > max) {
      return res.status(429).json({ message: 'Too many requests, please try again later', code: '429' });
    }
    return next();
  };
}

const app = express();
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (_req.path.startsWith('/api/')) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    // API responses must never be cached by browsers or proxies.
    res.setHeader('Cache-Control', 'no-store');
  } else {
    const csp = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "font-src 'self' data: https:",
      "connect-src 'self' blob: https://juris.ph https://*.supabase.co wss://*.supabase.co",
      "worker-src 'self' blob:",
      "frame-src 'self' blob:",
      "child-src 'self' blob:",
      "base-uri 'self'",
      "frame-ancestors 'self'",
      "form-action 'self'",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
  }
  next();
});

const apiRateLimit = rateLimiter({ windowMs: 60 * 1000, max: 600 });
app.use('/api', apiRateLimit);
const CORS_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:7700,http://127.0.0.1:7700').split(',').map((s) => s.trim()).filter(Boolean);
app.use(
  cors({
    origin(origin, cb) {
      // Non-browser clients (curl, tests) have no Origin — allow them.
      if (!origin) return cb(null, true);
      if (CORS_ORIGINS.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    credentials: false,
  })
);
// Table + auth routes parse their own JSON bodies; keep global parsing off so
// multipart storage posts pass through untouched.
app.disable('x-powered-by');

// Health check (operational probe only — no product/version details)
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

const authRateLimit = rateLimiter({
  windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 30),
});

app.use('/api/auth/login', authRateLimit);
app.use('/api/auth/register', authRateLimit);
app.use('/api/auth', express.json({ limit: '2mb' }), authRouter);
app.use('/api/storage', storageRouter);
app.use('/api/functions', functionsRouter);
app.use('/api/juris', jurisRouter);
app.use('/api', qdrantRouter);
app.use('/api/system', systemRouter);
// Tables route handlers apply express.json per-route (POST/PATCH only),
// so GET/DELETE requests that carry no body pass through untouched.
app.use('/api', tablesRouter);

// Supabase-compatible surface (/auth/v1, /rest/v1, /storage/v1, /functions/v1, /roles)
// so the existing supabase-js client works against this host when VITE_SUPABASE_URL
// is set to the app origin. Hosted Supabase remains untouched for GitHub Pages.
app.use(supabaseCompatRouter);

// Serve the built frontend (single-process production deployment).
const distDir = process.env.DIST_DIR
  ? path.resolve(process.env.DIST_DIR)
  : (fs.existsSync(path.resolve(__dirname, '..', 'dist'))
      ? path.resolve(__dirname, '..', 'dist')
      : path.resolve(__dirname, 'dist'));
const frontendRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api).*/, frontendRateLimit, (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  const status =
    err?.type === 'entity.too.large' || err?.name === 'MulterError' ? 413 :
    err instanceof SyntaxError && err?.status ? 400 :
    typeof err?.status === 'number' ? err.status : 500;
  console.error('[server] Unhandled error:', err?.message || err);
  res.status(status).json({ message: status === 500 ? 'Internal server error' : 'Request error', code: String(status) });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`LexStudious server running on http://${HOST}:${PORT}`);
  console.log(`SQLite database: ${path.join(dataDir, 'lexstudious.db')}`);
});
server.timeout = 30000;
server.headersTimeout = 35000;

function shutdown(signal) {
  console.log(`[server] Received ${signal}, shutting down...`);
  server.close(() => {
    try { db.close(); } catch (e) { console.error(e); }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
