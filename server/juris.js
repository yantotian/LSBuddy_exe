/**
 * Proxy for the Philippine legal knowledge search service.
 *
 * Adds a 5-minute in-memory cache plus stale-while-revalidate + in-flight
 * request deduplication so repeated searches (or rapid repeat clicks) do not
 * re-hit the upstream. Upstream calls also get a bounded timeout so a slow
 * service cannot hang the browser indefinitely.
 */
import './loadEnv.js';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from './auth.js';

const BASE_URL = process.env.JURIS_API_BASE_URL || 'https://juris.ph/api/v1';
const CACHE_TTL_MS = 1000 * 60 * 5;          // 5 minutes fresh
const STALE_GRACE_MS = 1000 * 60 * 10;      // serve stale for up to 15 min total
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

async function fetchUpstream(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(url, {
      headers: { Accept: 'application/json' },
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

async function getOrFetch(url) {
  if (inflight.has(url)) return inflight.get(url);
  const promise = (async () => {
    const data = await fetchUpstream(url);
    cache.set(url, { data, ts: Date.now() });
    pruneCache();
    return data;
  })().finally(() => inflight.delete(url));
  inflight.set(url, promise);
  return promise;
}

export const jurisRouter = express.Router();

const jurisRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
jurisRouter.use(jurisRateLimiter);
jurisRouter.use(requireAuth);

jurisRouter.get('/search', async (req, res) => {
  const { dataset, q, year, article, section, limit = '5' } = req.query;

  if (!dataset || !q) {
    return res.status(400).json({ error: 'dataset and q are required', code: '400' });
  }
  const query = String(q).trim();
  if (query.length < 2 || query.length > 500) {
    return res.status(400).json({ error: 'q must be 2-500 characters', code: '400' });
  }
  let limitNum = parseInt(String(limit), 10);
  if (Number.isNaN(limitNum) || limitNum < 1) limitNum = 5;
  if (limitNum > 25) limitNum = 25;

  const params = new URLSearchParams({ dataset: String(dataset), q: query, limit: String(limitNum) });
  if (year) params.append('year', String(year));
  if (article) params.append('article', String(article));
  if (section) params.append('section', String(section));

  const url = `${BASE_URL}/search?${params.toString()}`;

  const cached = cache.get(url);
  const now = Date.now();
  if (cached) {
    const age = now - cached.ts;
    if (age <= CACHE_TTL_MS) {
      return res.json(cached.data);
    }
    if (age <= STALE_GRACE_MS) {
      if (!inflight.has(url)) {
        void getOrFetch(url)
          .then((data) => { cache.set(url, { data, ts: Date.now() }); pruneCache(); })
          .catch(() => { /* keep stale */ });
      }
      return res.json(cached.data);
    }
  }

  try {
    const data = await getOrFetch(url);
    res.json(data);
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 502;
    res.status(status).json({
      error: 'Upstream request failed',
      code: String(status),
    });
  }
});
