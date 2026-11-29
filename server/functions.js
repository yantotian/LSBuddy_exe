/**
 * Built-in functions API. Replaces the Supabase Edge Functions that proxied
 * to the Miaoda/MeDo (appmedo.com) gateways:
 *
 *   POST /api/functions/ocr-parse-image — local OCR via tesseract.js
 *
 * Exports (notes, presentation decks, backups) are generated and downloaded
 * locally on the client, so no external authentication or cloud account is
 * required.
 */
import express from 'express';
import rateLimit from 'express-rate-limit';
import { PDFParse } from 'pdf-parse';
import { requireAuth } from './auth.js';
import { db } from './db.js';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, domainToASCII } from 'node:url';
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const __dirname = (() => { try { return path.dirname(fileURLToPath(import.meta.url)); } catch { return process.cwd(); } })();
// Tesseract language models are cached here (server/data is git-ignored).
const OCR_CACHE_PATH = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
// Optional strict allow-list for remote OCR URLs (comma-separated hostnames).
// Example: REMOTE_OCR_ALLOWED_HOSTS=images.example.com,cdn.example.org
const REMOTE_OCR_ALLOWED_HOSTS = (process.env.REMOTE_OCR_ALLOWED_HOSTS || '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

function isAllowedRemoteHost(hostname) {
  if (!hostname) return false;
  const host = String(hostname).toLowerCase();
  if (REMOTE_OCR_ALLOWED_HOSTS.length === 0) return false;
  return REMOTE_OCR_ALLOWED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export const functionsRouter = express.Router();

const functionsRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
functionsRouter.use(functionsRateLimiter);
functionsRouter.use(requireAuth);
functionsRouter.use(express.json({ limit: '15mb' }));

// ---------------------------------------------------------------------------
// OCR — fully local, no external gateway, no API key needed
// ---------------------------------------------------------------------------
// Cache one worker per language so switching languages does not thrash, and
// so a failed worker can be evicted and retried instead of poisoning the
// cache with a rejected promise forever.
const OCR_CACHE = new Map(); // language -> worker promise

const TESSERACT_OEM = 1; // LSTM_ONLY

const ALLOWED_OCR_LANGUAGES = new Set(['eng', 'fil', 'tgl', 'spa', 'fra', 'kor']);
const MAX_OCR_WORKERS = 3;

function normalizeLanguage(lang) {
  const raw = String(lang || 'eng').trim().toLowerCase();
  const parts = raw.split('+').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return 'eng';
  for (const p of parts) {
    if (!ALLOWED_OCR_LANGUAGES.has(p)) {
      throw new Error(`Unsupported OCR language "${p}". Allowed: eng, fil, tgl, spa, fra, kor`);
    }
  }
  return parts.join('+');
}


function isPdfBuffer(buf) {
  if (!buf || buf.length < 5) return false;
  return buf.slice(0, 5).toString('ascii') === '%PDF-';
}

async function extractPdfText(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return (result?.text || '').trim();
  } finally {
    try { await parser.destroy(); } catch { /* ignore */ }
  }
}

async function getWorker(language) {
  const lang = normalizeLanguage(language);
  if (OCR_CACHE.has(lang)) {
    try {
      return await OCR_CACHE.get(lang);
    } catch (err) {
      // Evict a poisoned entry so the next call can recreate it.
      OCR_CACHE.delete(lang);
      throw err;
    }
  }
  if (OCR_CACHE.size >= MAX_OCR_WORKERS) {
    const oldest = OCR_CACHE.keys().next().value;
    OCR_CACHE.delete(oldest);
  }

  const promise = (async () => {
    const tesseract = await import('tesseract.js');
    const worker = await tesseract.createWorker(lang, TESSERACT_OEM, {
      cachePath: OCR_CACHE_PATH,
      logger: (m) => {
        if (m?.status === 'recognizing text') {
          // Keep server logs informative without being noisy.
          if (Math.round((m.progress || 0) * 100) % 25 === 0) {
            console.log(`[ocr] ${lang}: ${Math.round((m.progress || 0) * 100)}%`);
          }
        }
      },
    });
    return worker;
  })();

  OCR_CACHE.set(lang, promise);
  try {
    return await promise;
  } catch (err) {
    OCR_CACHE.delete(lang);
    throw err;
  }
}

async function recognizeImage(source, options = {}) {
  const language = normalizeLanguage(options.language);
  const isTable = !!options.isTable;

  const worker = await getWorker(language);

  // Table mode benefits from a different page-segmentation mode.
  if (isTable && typeof worker.setParameters === 'function') {
    try {
      await worker.setParameters({ tessedit_pageseg_mode: '6' }); // uniform block
    } catch {
      /* ignore — keep default PSM */
    }
  }

  let result;
  try {
    result = await worker.recognize(source);
  } catch (err) {
    // Evict and retry once with a fresh worker in case the worker died.
    OCR_CACHE.delete(language);
    const fresh = await getWorker(language);
    result = await fresh.recognize(source);
  }
  return (result?.data?.text || '').trim();
}

// ---------------------------------------------------------------------------
// SSRF-safe public fetch for OCR imageUrl (C5)
// ---------------------------------------------------------------------------
function isPrivateIp(ip) {
  if (!net.isIP(ip)) return true;
  const v = ip.split('.').map(Number);
  if (ip === '::1' || ip.startsWith('fe80') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (v.length === 4) {
    if (v[0] === 127 || v[0] === 10 || v[0] === 0) return true;
    if (v[0] === 172 && v[1] >= 16 && v[1] <= 31) return true;
    if (v[0] === 192 && v[1] === 168) return true;
    if (v[0] === 169 && v[1] === 254) return true;
    if (v[0] === 100 && v[1] >= 64 && v[1] <= 127) return true;
  }
  return false;
}

async function assertPublicHost(hostname) {
  const host = String(hostname).toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private/internal host blocked.');
  }
  const results = await lookup(host, { all: true });
  if (!results.length) throw new Error('DNS lookup failed.');
  for (const r of results) {
    if (isPrivateIp(r.address)) throw new Error('Private/internal IP blocked.');
  }
}

const MAX_REMOTE_BYTES = 10 * 1024 * 1024;

async function fetchPublicImage(imageUrl) {
  let current = String(imageUrl);
  let redirects = 0;
  while (true) {
    let u;
    try { u = new URL(current); } catch { throw new Error('Invalid imageUrl.'); }
    if (u.protocol !== 'https:') {
      throw new Error('Only https: image URLs are allowed for remote OCR.');
    }
    if (u.username || u.password) {
      throw new Error('Credentials in URL are not allowed.');
    }
    if (u.port && !['443'].includes(u.port)) {
      throw new Error('Non-standard ports blocked.');
    }
    const asciiHost = domainToASCII(u.hostname);
    if (!asciiHost) {
      throw new Error('Invalid host.');
    }
    const normalizedHost = asciiHost.replace(/\.+$/, '');
    if (!normalizedHost) {
      throw new Error('Invalid host.');
    }
    if (!isAllowedRemoteHost(normalizedHost)) {
      throw new Error('Host is not allowed for remote OCR.');
    }
    await assertPublicHost(normalizedHost);
    const requestUrl = new URL(`https://${normalizedHost}`);
    requestUrl.pathname = u.pathname;
    requestUrl.search = u.search;
    requestUrl.hash = '';
    const response = await fetch(requestUrl.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: { Accept: 'image/*,application/pdf' },
    });
    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) throw new Error(`Remote server returned ${response.status}.`);
      if (++redirects > 3) throw new Error('Too many redirects.');
      current = new URL(loc, u).toString();
      continue;
    }
    if (!response.ok) {
      throw new Error(`Could not download image (${response.status}). Public image URLs only.`);
    }
    const contentType = response.headers.get('content-type') || '';
    // Pre-buffer checks (M26: cap output too)
    if (!contentType.startsWith('image/') && !contentType.includes('pdf') && !contentType.includes('octet-stream')) {
      throw new Error('Only image files (png, jpg, webp...) or PDFs are supported by local OCR.');
    }
    const len = Number(response.headers.get('content-length') || 0);
    if (len > MAX_REMOTE_BYTES) throw new Error('Remote file too large (max 10MB).');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Remote file has no body.');
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_REMOTE_BYTES) throw new Error('Remote file too large (max 10MB).');
      chunks.push(value);
    }
    return { buffer: Buffer.concat(chunks), contentType };
  }
}

functionsRouter.post('/ocr-parse-image', async (req, res) => {
  const { base64Image, imageUrl, language, isTable } = req.body || {};
  const ocrSpace = { ParsedResults: [{ ParsedText: '' }], IsErroredOnProcessing: false };

  try {
    let text = '';
    const opts = { language, isTable: !!isTable };
    if (base64Image) {
      const dataUrl = String(base64Image);
      const b64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
      const buffer = Buffer.from(b64, 'base64');
      if (!buffer || buffer.length === 0) {
        throw new Error('The uploaded image is empty or could not be decoded.');
      }
      if (isPdfBuffer(buffer)) {
        text = await extractPdfText(buffer);
        if (!text) {
          throw new Error('This PDF appears to be scanned (image-based). Please convert the page to an image (PNG/JPG) and upload that for OCR.');
        }
      } else {
        text = await recognizeImage(buffer, opts);
      }
    } else if (imageUrl) {
      const { buffer, contentType } = await fetchPublicImage(imageUrl);
      if (!buffer || buffer.length === 0) {
        throw new Error('The downloaded image is empty.');
      }
      // PDFs handled separately below; images must be image/*.
      if (!contentType.startsWith('image/') && !contentType.includes('pdf') && !isPdfBuffer(buffer)) {
        throw new Error(
          'Only image files (png, jpg, webp...) or PDFs are supported by local OCR.'
        );
      }
      if (contentType.includes('pdf') || isPdfBuffer(buffer)) {
        text = await extractPdfText(buffer);
        if (!text) {
          throw new Error('This PDF appears to be scanned (image-based). Please convert the page to an image (PNG/JPG) and upload that for OCR.');
        }
      } else {
        text = await recognizeImage(buffer, opts);
      }
    } else {
      ocrSpace.IsErroredOnProcessing = true;
      ocrSpace.ParsedResults[0].ErrorMessage = 'Provide either base64Image or imageUrl.';
      return res.json(ocrSpace);
    }
    ocrSpace.ParsedResults[0].ParsedText = text;
    res.json(ocrSpace);
  } catch (err) {
    ocrSpace.IsErroredOnProcessing = true;
    ocrSpace.ParsedResults[0].ErrorMessage = err.message || 'OCR processing failed';
    res.json(ocrSpace);
  }
});


// ---------------------------------------------------------------------------
// Case digest extraction from uploaded PDFs
// ---------------------------------------------------------------------------
const UPLOADS_DIR = process.env.DATA_DIR
  ? path.join(path.resolve(process.env.DATA_DIR), 'uploads')
  : path.join(__dirname, 'data', 'uploads');

function resolveUploadPath(bucket, objectPath) {
  const segments = String(objectPath || '')
    .split(/[/\\]/)
    .filter((seg) => seg && seg !== '.' && seg !== '..');
  if (segments.length === 0) return null;
  const abs = path.resolve(UPLOADS_DIR, bucket, ...segments);
  const root = path.resolve(UPLOADS_DIR, bucket);
  if (!abs.startsWith(root + path.sep)) return null;
  return abs;
}

function parseCaseDigestFields(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fields = {
    case_title: null,
    gr_number: null,
    decision_date: null,
    ponente: null,
    area_of_law: null,
    facts: text ? String(text).slice(0, 20000) : null,
  };

  const grMatch = text.match(/G\.R\.\s*No\.\s*[A-Z0-9][A-Z0-9\-]*/i);
  if (grMatch) fields.gr_number = grMatch[0].replace(/\s+/g, ' ').trim();

  const grIndex = lines.findIndex((l) => /G\.R\.\s*No\./i.test(l));
  if (grIndex > 0) {
    fields.case_title = lines.slice(0, grIndex).join(' ').trim() || null;
  } else if (lines.length > 0) {
    fields.case_title = lines[0];
  }

  const dateMatch = text.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}/i
  );
  if (dateMatch) {
    const parsed = new Date(dateMatch[0] + ' UTC');
    if (!isNaN(parsed.getTime())) {
      fields.decision_date = parsed.toISOString().slice(0, 10);
    } else {
      fields.decision_date = dateMatch[0];
    }
  }

  const ponenteMatch = text.match(/Ponente\s*[:\-]\s*([^\n]+)/i);
  if (ponenteMatch) {
    fields.ponente = ponenteMatch[1].trim();
  } else {
    const justiceMatch = text.match(/([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*),?\s*J\./);
    if (justiceMatch) fields.ponente = justiceMatch[1].trim();
  }

  return fields;
}

functionsRouter.post('/extract-case-digest', async (req, res) => {
  const { path: objectPath, bucket = 'documents' } = req.body || {};
  if (!objectPath) {
    return res.status(400).json({ message: 'path is required', code: '400' });
  }
  if (!['study_attachments', 'avatars', 'documents'].includes(bucket)) {
    return res.status(400).json({ message: `Unknown bucket: ${bucket}`, code: '400' });
  }

  const record = db
    .prepare('SELECT * FROM storage_objects WHERE bucket_id = ? AND name = ? AND user_id = ?')
    .get(bucket, objectPath, req.user.id);
  if (!record) {
    return res.status(404).json({ message: 'Uploaded file not found', code: '404' });
  }

  const abs = resolveUploadPath(bucket, objectPath);
  if (!abs || !fs.existsSync(abs)) {
    return res.status(404).json({ message: 'Uploaded file missing on disk', code: '404' });
  }

  try {
    const buffer = fs.readFileSync(abs);
    const text = await extractPdfText(buffer);
    if (!text) {
      return res.status(422).json({
        message: 'This PDF appears to be scanned (image-based). No text could be extracted.',
        code: '422',
      });
    }
    const fields = parseCaseDigestFields(text);
    res.json({ data: { text, fields }, error: null });
  } catch (err) {
    res.status(500).json({ message: err?.message || 'Failed to extract case digest', code: '500' });
  }
});
