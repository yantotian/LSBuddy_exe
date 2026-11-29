import './loadEnv.js';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from './auth.js';

const BASE_URL = process.env.JURIS_QDRANT_BASE_URL || 'https://juris.ph/api/qdrant';
const CACHE_TTL_MS = 1000 * 60 * 5;
const STALE_GRACE_MS = 1000 * 60 * 10;
const UPSTREAM_TIMEOUT_MS = 15000;
const MAX_ENTRIES = 250;

const cache = new Map();
const inflight = new Map();

function pruneCache() {
  if (cache.size <= MAX_ENTRIES) return;
  const excess = cache.size - MAX_ENTRIES;
  const keys = [...cache.keys()].slice(0, excess);
  for (const k of keys) cache.delete(k);
}

function sortForCache(value) {
  if (Array.isArray(value)) return value.map(sortForCache);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortForCache(value[key]);
    }
    return out;
  }
  return value;
}

function cacheKey(body) {
  try {
    return JSON.stringify(sortForCache(body || {}));
  } catch {
    return JSON.stringify(body);
  }
}

async function fetchUpstream(body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(`${BASE_URL}/juris-decisions/retrieve`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body ?? {}),
      signal: controller.signal,
    });
    if (!upstream.ok) {
      const text = await upstream.text().catch(() => '');
      const err = new Error(`Upstream HTTP ${upstream.status}`);
      err.status = upstream.status;
      err.detail = text.slice(0, 500);
      throw err;
    }
    return await upstream.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getOrFetch(key, body) {
  if (inflight.has(key)) return inflight.get(key);
  const promise = (async () => {
    const data = await fetchUpstream(body);
    cache.set(key, { data, ts: Date.now() });
    pruneCache();
    return data;
  })().finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

export const qdrantRouter = express.Router();

const qdrantRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
qdrantRouter.use(qdrantRateLimiter);
qdrantRouter.use(requireAuth);

qdrantRouter.post('/qdrant/juris-decisions/retrieve', express.json({ limit: '512kb' }), async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ message: 'Invalid body', code: '400' });
  }
  const key = cacheKey(body);
  if (key.length > 10000) {
    return res.status(400).json({ message: 'Request too large', code: '400' });
  }

  const cached = cache.get(key);
  const now = Date.now();
  if (cached) {
    const age = now - cached.ts;
    if (age <= CACHE_TTL_MS) {
      return res.json(cached.data);
    }
    if (age <= STALE_GRACE_MS) {
      if (!inflight.has(key)) {
        void getOrFetch(key, body)
          .then((data) => { cache.set(key, { data, ts: Date.now() }); pruneCache(); })
          .catch(() => { /* keep stale */ });
      }
      return res.json(cached.data);
    }
  }

  try {
    const data = await getOrFetch(key, body);
    res.json(data);
  } catch {
    res.status(502).json({
      message: 'Upstream request failed',
      code: '502',
    });
  }
});
