#!/usr/bin/env node
/**
 * Downloads static TTF font files used by the PDF export engine into public/fonts/.
 * Uses the Google Fonts CSS API with a legacy User-Agent so it serves Truetype URLs.
 *
 * Usage: node scripts/fetch-export-fonts.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'public', 'fonts');

// profile preferred_font value -> local file prefix + Google Fonts family axis
const FAMILIES = [
  { prefix: 'PlayfairDisplay', family: 'Playfair+Display' },
  { prefix: 'Tinos', family: 'Tinos' },
  { prefix: 'Gelasio', family: 'Gelasio' },
  { prefix: 'EBGaramond', family: 'EB+Garamond' },
  { prefix: 'Arimo', family: 'Arimo' },
];

// A pre-WOFF User-Agent makes the css2 endpoint return Truetype sources.
const LEGACY_UA =
  'Mozilla/5.0 (Windows; U; Windows NT 5.1; en-US; rv:1.8.1.13) Gecko/20080311 Firefox/2.0.0.13';

// The legacy endpoint yields one face per request, so each style is fetched separately.
const STYLE_SPECS = [
  { key: 'Regular', axis: 'wght@400' },
  { key: 'Bold', axis: 'wght@700' },
  { key: 'Italic', axis: 'ital@1' },
  { key: 'BoldItalic', axis: 'ital,wght@1,700' },
];

async function fetchBuffer(url) {
  const res = await fetch(url, { headers: { 'User-Agent': LEGACY_UA } });
  if (!res.ok) throw new Error(`Request failed (${res.status}) for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

function extractUrl(css) {
  const m = css.match(/url\((https:[^)]+)\)/);
  return m ? m[1] : null;
}

function isTtf(buf) {
  if (buf.length < 4) return false;
  const tag = buf.readUInt32BE(0);
  return tag === 0x00010000 || tag === 0x74727565 /* 'true' */ || tag === 0x4f54544f /* 'OTTO' */;
}

async function downloadFamily({ prefix, family }) {
  for (const { key, axis } of STYLE_SPECS) {
    const cssUrl = `https://fonts.googleapis.com/css2?family=${family}:${axis}`;
    const css = await fetchBuffer(cssUrl).then((b) => b.toString('utf8'));
    const fontUrl = extractUrl(css);
    if (!fontUrl) throw new Error(`No font URL for ${prefix} ${key}`);
    const buf = await fetchBuffer(fontUrl);
    if (!isTtf(buf)) throw new Error(`${prefix}-${key} is not a TTF (got ${buf.length} bytes)`);
    const file = path.join(OUT_DIR, `${prefix}-${key}.ttf`);
    await writeFile(file, buf);
    console.log(`  saved ${path.relative(ROOT, file)} (${(buf.length / 1024).toFixed(0)} KB)`);
  }
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  let failed = 0;
  for (const family of FAMILIES) {
    console.log(`Fetching ${family.prefix}...`);
    try {
      await downloadFamily(family);
    } catch (err) {
      failed += 1;
      console.error(`  FAILED ${family.prefix}: ${err.message}`);
    }
  }
  if (failed) {
    console.error(`\n${failed} famil(ies) failed. pdfExport falls back to NotoSans for missing families.`);
    process.exitCode = 1;
  } else {
    console.log('\nAll export font families downloaded.');
  }
}

main();
