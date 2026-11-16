import { supabase } from '@/db/client';

export interface OcrParams {
  base64Image?: string;
  imageUrl?: string;
  language?: string;
  isTable?: boolean;
}

const MAX_ATTEMPTS = 3;

function simpleHash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

function ocrCacheKey(params: OcrParams, language: string): string {
  const source = params.base64Image || params.imageUrl || '';
  return `lexstudious.ocr.cache.${simpleHash(`${language}:${source}`)}`;
}

function readOcrCache(params: OcrParams, language: string): OcrResult | null {
  try {
    const raw = localStorage.getItem(ocrCacheKey(params, language));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.text ? { text: parsed.text, source: 'cache' as const } : null;
  } catch {
    return null;
  }
}

function writeOcrCache(params: OcrParams, language: string, text: string): void {
  try {
    localStorage.setItem(ocrCacheKey(params, language), JSON.stringify({ text, cachedAt: new Date().toISOString() }));
  } catch {
  }
}

export interface OcrResult {
  text: string;
  source: 'server' | 'cache';
}

/**
 * Run OCR against the local backend. Retries a few times on transient
 * network failures so a single dropped request does not surface as
 * "Failed to fetch" to the user.
 */
export async function runOcr(params: OcrParams): Promise<OcrResult> {
  const language = (params.language || 'eng').trim() || 'eng';
  let lastErr: any = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const { data, error } = await supabase.functions.invoke('ocr-parse-image', {
        body: { ...params, language },
      });
      if (error) throw error;
      if (data?.IsErroredOnProcessing) {
        throw new Error(data?.ParsedResults?.[0]?.ErrorMessage || 'OCR processing failed');
      }
      const text = data?.ParsedResults?.[0]?.ParsedText || '';
      writeOcrCache(params, language, text);
      return { text, source: 'server' };
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      const isNetworkFailure =
        /failed to fetch/i.test(msg) ||
        /networkerror/i.test(msg) ||
        /load failed/i.test(msg) ||
        err?.name === 'TypeError';
      if (isNetworkFailure) {
        const cached = readOcrCache(params, language);
        if (cached) return cached;
      }
      if (!isNetworkFailure || attempt === MAX_ATTEMPTS) {
        throw new Error(
          isNetworkFailure
            ? 'OCR server is unreachable. Please start the backend with "npm run server" (or "npm run dev") and try again.'
            : err?.message || 'OCR processing failed'
        );
      }
      // Brief backoff before retrying.
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  throw lastErr;
}