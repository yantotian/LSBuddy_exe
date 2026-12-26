/* Text-based PDF export using pdfmake (no screenshots/canvas). */
import * as pdfMakeModule from 'pdfmake/build/pdfmake';
import type { TDocumentDefinitions, Content, ContentText, ContentTable, TableCell } from 'pdfmake/interfaces';

const pdfMake: any = (pdfMakeModule as any).default || (pdfMakeModule as any);

const PAGE_SIZES: Record<'A4' | 'Letter' | 'Legal', 'A4' | 'LETTER' | 'LEGAL'> = {
  A4: 'A4',
  Letter: 'LETTER',
  Legal: 'LEGAL',
};
const PAGE_MARGINS: [number, number, number, number] = [72, 72, 72, 72]; // 1in in points
const PAGE_WIDTHS: Record<'A4' | 'Letter' | 'Legal', number> = {
  A4: 595.28,
  Letter: 612,
  Legal: 612,
};
function contentWidthFor(paperSize: 'A4' | 'Letter' | 'Legal'): number {
  return PAGE_WIDTHS[paperSize] || PAGE_WIDTHS.A4;
}

interface PdfMeta {
  title?: string;
  grNumber?: string | null;
  subject?: string;
  author?: string;
  footerLabel?: string;
  notFoundMessage?: string;
  emptyMessage?: string;
}

type InlineStyle = { bold?: boolean; italic?: boolean; underline?: boolean; decoration?: 'lineThrough' };
type InlineRun = InlineStyle & { text: string; link?: string };
type Block =
  | { type: 'heading'; level: 1 | 2 | 3; runs: InlineRun[]; align?: 'left' | 'center' | 'right' | 'justify' }
  | { type: 'paragraph'; runs: InlineRun[]; align?: 'left' | 'center' | 'right' | 'justify'; indent?: number }
  | { type: 'list-item'; runs: InlineRun[]; ordered: boolean; index: number; level: number }
  | { type: 'blockquote'; runs: InlineRun[] }
  | { type: 'table'; rows: TableCellDef[][] }
  | { type: 'hr' }
  | { type: 'spacer'; size?: number };
type TableCellDef = { runs: InlineRun[]; header?: boolean };

type FontFileKey = 'normal' | 'bold' | 'italics' | 'bolditalics';

const FONT_FAMILIES: Record<string, Record<FontFileKey, string>> = {
  NotoSans: {
    normal: 'NotoSans-Regular.ttf',
    bold: 'NotoSans-Bold.ttf',
    italics: 'NotoSans-Italic.ttf',
    bolditalics: 'NotoSans-BoldItalic.ttf',
  },
  PlayfairDisplay: {
    normal: 'PlayfairDisplay-Regular.ttf',
    bold: 'PlayfairDisplay-Bold.ttf',
    italics: 'PlayfairDisplay-Italic.ttf',
    bolditalics: 'PlayfairDisplay-BoldItalic.ttf',
  },
  Tinos: {
    normal: 'Tinos-Regular.ttf',
    bold: 'Tinos-Bold.ttf',
    italics: 'Tinos-Italic.ttf',
    bolditalics: 'Tinos-BoldItalic.ttf',
  },
  Gelasio: {
    normal: 'Gelasio-Regular.ttf',
    bold: 'Gelasio-Bold.ttf',
    italics: 'Gelasio-Italic.ttf',
    bolditalics: 'Gelasio-BoldItalic.ttf',
  },
  EBGaramond: {
    normal: 'EBGaramond-Regular.ttf',
    bold: 'EBGaramond-Bold.ttf',
    italics: 'EBGaramond-Italic.ttf',
    bolditalics: 'EBGaramond-BoldItalic.ttf',
  },
  Arimo: {
    normal: 'Arimo-Regular.ttf',
    bold: 'Arimo-Bold.ttf',
    italics: 'Arimo-Italic.ttf',
    bolditalics: 'Arimo-BoldItalic.ttf',
  },
};

// Maps the profile's preferred_font value to a bundled font family above.
const PREFERRED_FONT_FAMILIES: Record<string, string> = {
  PlayfairDisplay: 'PlayfairDisplay',
  'Times New Roman': 'Tinos',
  Georgia: 'Gelasio',
  Garamond: 'EBGaramond',
  Arial: 'Arimo',
};

const loadedFamilies = new Map<string, Record<FontFileKey, ArrayBuffer>>();
const inFlightLoads = new Map<string, Promise<boolean>>();

async function loadFontFamily(name: string): Promise<boolean> {
  if (loadedFamilies.has(name)) return true;
  const pending = inFlightLoads.get(name);
  if (pending) return pending;

  const files = FONT_FAMILIES[name];
  if (!files) return false;

  const load = (async () => {
    const data = {} as Record<FontFileKey, ArrayBuffer>;
    const entries = Object.entries(files) as [FontFileKey, string][];
    const results = await Promise.all(
      entries.map(async ([key, file]) => {
        try {
          const url = `${(import.meta as any).env?.BASE_URL || '/'}fonts/${file}`;
          const res = await fetch(url);
          if (!res.ok) return null;
          return [key, await res.arrayBuffer()] as const;
        } catch {
          return null;
        }
      })
    );
    if (results.some((r) => r === null)) return false;
    for (const [key, buf] of results as ReadonlyArray<readonly [FontFileKey, ArrayBuffer]>) {
      data[key] = buf;
    }
    loadedFamilies.set(name, data);
    (pdfMake as any).fonts = { ...(pdfMake as any).fonts, [name]: data };
    return true;
  })().finally(() => inFlightLoads.delete(name));

  inFlightLoads.set(name, load);
  return load;
}

/**
 * Ensures the preferred font family (and the NotoSans fallback) are registered
 * with pdfmake. Returns the pdfmake font name to use, or '' for the built-in
 * Roboto fallback when nothing could be loaded.
 */
async function ensureFonts(preferred?: string | null): Promise<string> {
  const preferredFamily = (preferred && PREFERRED_FONT_FAMILIES[preferred]) || null;
  if (preferredFamily && preferredFamily !== 'NotoSans') {
    if (await loadFontFamily(preferredFamily)) return preferredFamily;
  }
  if (await loadFontFamily('NotoSans')) return 'NotoSans';
  return '';
}

// Line spacing of the export currently being built (set synchronously before content generation).
let activeLineHeight = 1.25;

function parseLineSpacing(value?: string | null, fallback = 1.5): number {
  const n = parseFloat(String(value ?? ''));
  return Number.isFinite(n) && n >= 1 && n <= 3 ? n : fallback;
}

function decodeEntities(text: string): string {
  return String(text)
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&(nbsp|lt|gt|quot|amp|#39);/g, (entity) => {
      const entities: Record<string, string> = {
        '&nbsp;': ' ',
        '&lt;': '<',
        '&gt;': '>',
        '&quot;': '"',
        '&#39;': "'",
        '&amp;': '&',
      };
      return entities[entity] ?? entity;
    });
}

function normalizeText(s: string): string {
  return (s || '').replace(/\u00a0/g, ' ').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').replace(/\r\n?/g, '\n');
}

function cleanRuns(runs: InlineRun[]): InlineRun[] {
  const out: InlineRun[] = [];
  for (const r of runs) {
    const text = normalizeText(r.text).replace(/[ \t]+/g, ' ');
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic && !!last.underline === !!r.underline && !!last.decoration === !!r.decoration && last.link === r.link) last.text += text;
    else out.push({ ...r, text });
  }
  if (out.length) { out[0].text = out[0].text.replace(/^\s+/, ''); out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, ''); }
  return out.filter(r => r.text.length > 0);
}
function textFromRuns(runs: InlineRun[]): string { return runs.map(r => r.text).join(''); }
function hasVisibleText(runs: InlineRun[]): boolean { return textFromRuns(runs).trim().length > 0; }

function getAlign(el: Element): 'left' | 'center' | 'right' | 'justify' | undefined {
  const style = (el.getAttribute('style') || '').toLowerCase();
  const m = style.match(/text-align\s*:\s*(left|center|right|justify)/);
  if (m) return m[1] as any;
  const align = (el.getAttribute('align') || '').toLowerCase();
  if (['left', 'center', 'right', 'justify'].includes(align)) return align as any;
  if (el.classList.contains('ql-align-center')) return 'center';
  if (el.classList.contains('ql-align-right')) return 'right';
  if (el.classList.contains('ql-align-justify')) return 'justify';
  return undefined;
}

function parseInline(node: Node, style: InlineStyle, link?: string): InlineRun[] {
  if (node.nodeType === Node.TEXT_NODE) return [{ text: node.nodeValue || '', ...style, link }];
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return [{ text: '\n', ...style, link }];
  const next: InlineStyle = {
    bold: style.bold || tag === 'strong' || tag === 'b',
    italic: style.italic || tag === 'em' || tag === 'i',
    underline: style.underline || tag === 'u',
    decoration: style.decoration || (tag === 's' || tag === 'strike' || tag === 'del' ? 'lineThrough' : undefined),
  };
  const nextLink = tag === 'a' ? (el.getAttribute('href') || link) : link;
  const runs: InlineRun[] = [];
  el.childNodes.forEach((child) => runs.push(...parseInline(child, next, nextLink)));
  return runs;
}

function sanitizeRichHtml(html: string): string {
  let s = html;
  let prev: string;
  do {
    prev = s;
    s = s.replace(/<\s*(script|style|iframe|object|embed|link|meta|base|form|noscript)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    s = s.replace(/<\s*(script|style|iframe|object|embed|link|meta|base|form|noscript)\b[^>]*\/?>/gi, '');
  } while (s !== prev);
  do {
    prev = s;
    s = s.replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  } while (s !== prev);
  s = s.replace(/\s(href|src|action|formaction)\s*=\s*(")\s*(?:javascript|vbscript):[^"]*"/gi, ' $1="#"');
  s = s.replace(/\s(href|src|action|formaction)\s*=\s*(')\s*(?:javascript|vbscript):[^']*'/gi, " $1='#'");
  s = s.replace(/\s(href|src|action|formaction)\s*=\s*(?:javascript|vbscript):[^\s>]*/gi, ' $1="#"');
  return s;
}

function parseBlocksFromHtml(html?: string | null): Block[] {
  if (!html || !String(html).trim()) return [];
  const raw = String(html).trim();
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    return raw.split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => ({ type: 'paragraph', runs: [{ text: p }] }));
  }
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${sanitizeRichHtml(raw)}</body>`, 'text/html');
  const body = doc.body;
  const blocks: Block[] = [];

  const pushParagraphFromRuns = (runs: InlineRun[], align?: any) => {
    const parts: InlineRun[][] = [[]];
    for (const r of runs) {
      const segs = r.text.split('\n');
      segs.forEach((seg, i) => { if (i > 0) parts.push([]); if (seg) parts[parts.length - 1].push({ ...r, text: seg }); });
    }
    for (const part of parts) { const cleaned = cleanRuns(part); if (hasVisibleText(cleaned)) blocks.push({ type: 'paragraph', runs: cleaned, align }); }
  };

  const walkList = (listEl: Element, ordered: boolean, level: number) => {
    let idx = 0;
    Array.from(listEl.children).forEach((li) => {
      if (li.tagName.toLowerCase() !== 'li') return;
      idx += 1;
      const clone = li.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('ul,ol').forEach(n => n.remove());
      const runs = cleanRuns(parseInline(clone, {}));
      if (hasVisibleText(runs)) blocks.push({ type: 'list-item', runs, ordered, index: idx, level });
      Array.from(li.children).forEach(ch => { const t = ch.tagName.toLowerCase(); if (t === 'ul' || t === 'ol') walkList(ch, t === 'ol', level + 1); });
    });
  };

  const parseTable = (table: Element): Block | null => {
    const rows: TableCellDef[][] = [];
    table.querySelectorAll('tr').forEach((tr) => {
      const cells: TableCellDef[] = [];
      tr.querySelectorAll('th,td').forEach((cell) => {
        const isHeader = cell.tagName.toLowerCase() === 'th';
        const runs = cleanRuns(parseInline(cell, {}));
        cells.push({ runs: runs.length ? runs : [{ text: ' ' }], header: isHeader });
      });
      if (cells.length) rows.push(cells);
    });
    if (!rows.length) return null;
    return { type: 'table', rows };
  };

  const processElement = (el: Element) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      const runs = cleanRuns(parseInline(el, {}));
      if (hasVisibleText(runs)) blocks.push({ type: 'heading', level: tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3, runs, align: getAlign(el) });
      return;
    }
    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
      const blockChildren = Array.from(el.children).filter(c => ['p','div','section','article','ul','ol','table','blockquote','h1','h2','h3','h4','h5','h6','hr','pre'].includes(c.tagName.toLowerCase()));
      if (blockChildren.length > 0) {
        const clone = el.cloneNode(true) as HTMLElement;
        Array.from(clone.children).forEach(c => { if (['P','DIV','SECTION','ARTICLE','UL','OL','TABLE','BLOCKQUOTE','H1','H2','H3','H4','H5','H6','HR','PRE'].includes(c.tagName)) c.remove(); });
        const leading = cleanRuns(parseInline(clone, {}));
        if (hasVisibleText(leading)) pushParagraphFromRuns(leading, getAlign(el));
        Array.from(el.children).forEach(c => processElement(c));
        return;
      }
      const runs = cleanRuns(parseInline(el, {}));
      if (hasVisibleText(runs)) pushParagraphFromRuns(runs, getAlign(el));
      return;
    }
    if (tag === 'ul' || tag === 'ol') { walkList(el, tag === 'ol', 0); return; }
    if (tag === 'blockquote') { const runs = cleanRuns(parseInline(el, {})); if (hasVisibleText(runs)) blocks.push({ type: 'blockquote', runs }); return; }
    if (tag === 'pre') { const text = normalizeText(el.textContent || ''); text.split('\n').forEach(line => { if (line.trim()) blocks.push({ type: 'paragraph', runs: [{ text: line }] }); }); return; }
    if (tag === 'table') { const t = parseTable(el); if (t) blocks.push(t); return; }
    if (tag === 'hr') { blocks.push({ type: 'hr' }); return; }
    const blockChildren = Array.from(el.children).filter(c => ['p','div','section','article','ul','ol','table','blockquote','h1','h2','h3','h4','h5','h6','hr','pre'].includes(c.tagName.toLowerCase()));
    if (blockChildren.length) { Array.from(el.children).forEach(c => processElement(c)); return; }
    const runs = cleanRuns(parseInline(el, {}));
    if (hasVisibleText(runs)) pushParagraphFromRuns(runs, getAlign(el));
  };

  Array.from(body.childNodes).forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) { const t = normalizeText(node.nodeValue || '').trim(); if (t) blocks.push({ type: 'paragraph', runs: [{ text: t }] }); return; }
    if (node.nodeType === Node.ELEMENT_NODE) processElement(node as Element);
  });
  if (!blocks.length) { const runs = cleanRuns(parseInline(body, {})); if (hasVisibleText(runs)) pushParagraphFromRuns(runs); }
  return blocks;
}


function runsToPdfText(runs: InlineRun[]): ContentText | string {
  const cleaned = cleanRuns(runs);
  if (!cleaned.length) return '';
  if (cleaned.length === 1) {
    const r = cleaned[0];
    const hasStyle = r.bold || r.italic || r.underline || r.decoration || r.link;
    if (!hasStyle) return r.text;
    return { text: r.text, bold: !!r.bold, italics: !!r.italic, decoration: r.decoration ? r.decoration : (r.underline ? 'underline' : undefined), link: r.link || undefined } as any;
  }
  return {
    text: cleaned.map((r) => {
      const hasStyle = r.bold || r.italic || r.underline || r.decoration || r.link;
      if (!hasStyle) return r.text;
      return { text: r.text, bold: !!r.bold, italics: !!r.italic, decoration: r.decoration ? r.decoration : (r.underline ? 'underline' : undefined), link: r.link || undefined } as any;
    })
  } as any;
}

function textNode(runs: InlineRun[], extra: Record<string, unknown> = {}): ContentText {
  const v = runsToPdfText(runs);
  if (typeof v === 'string') return { text: v, ...(extra as any) } as any;
  return { ...(v as any), ...(extra as any) } as any;
}

function blocksToContent(blocks: Block[], baseFontSize: number, contentWidth?: number): Content[] {
  const out: Content[] = [];
  for (const block of blocks) {
    if (block.type === 'heading') {
      const size = block.level === 1 ? baseFontSize + 4 : block.level === 2 ? baseFontSize + 2 : baseFontSize + 0.5;
      out.push(textNode(block.runs.map(r => ({ ...r, bold: true })), { fontSize: size, bold: true, alignment: block.align || 'left', margin: [0, 2, 0, 4], unbreakable: true }) as any);
    } else if (block.type === 'paragraph') {
      out.push(textNode(block.runs, { fontSize: baseFontSize, alignment: block.align || 'justify', margin: [0, 0, 0, 6], lineHeight: activeLineHeight }) as any);
    } else if (block.type === 'list-item') {
      // Represent lists as indented paragraphs with bullet/number prefix (keeps real text and numbering).
      const prefix = block.ordered ? `${block.index}. ` : '? ';
      const indent = 10 + block.level * 14;
      out.push(textNode([{ text: prefix }, ...block.runs], { fontSize: baseFontSize, margin: [indent, 0, 0, 3], lineHeight: activeLineHeight, alignment: 'left' }) as any);
    } else if (block.type === 'blockquote') {
      out.push({ table: { widths: ['*'], body: [[textNode(block.runs, { fontSize: baseFontSize - 0.5, color: '#444444', margin: [4, 2, 2, 2] })]] }, layout: { hLineWidth: () => 0, vLineWidth: (i: number) => i === 0 ? 1.5 : 0, vLineColor: () => '#999999', paddingLeft: () => 6, paddingRight: () => 2, paddingTop: () => 2, paddingBottom: () => 2 }, margin: [6, 2, 0, 6], unbreakable: true } as any);
    } else if (block.type === 'hr') {
      const lineW = contentWidth || 450;
      out.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: lineW, y2: 0, lineWidth: 0.5, lineColor: '#888888' }], margin: [0, 4, 0, 6] } as any);
    } else if (block.type === 'spacer') {
      out.push({ text: ' ', fontSize: 4, margin: [0, 0, 0, block.size || 2] });
    } else if (block.type === 'table') {
      out.push(tableToContent(block.rows, baseFontSize));
    }
  }
  return out;
}

function tableToContent(rows: TableCellDef[][], baseFontSize: number): ContentTable {
  const colCount = Math.max(...rows.map(r => r.length), 1);
  const body: TableCell[][] = rows.map((row) => {
    const outRow: TableCell[] = [];
    for (let c = 0; c < colCount; c++) {
      const cell = row[c] || { runs: [{ text: ' ' }] };
      const cellRuns = cleanRuns(cell.runs.length ? cell.runs : [{ text: ' ' }]);
      outRow.push(textNode(cell.header ? cellRuns.map(r => ({ ...r, bold: true })) : cellRuns, { fontSize: Math.max(8.5, baseFontSize - 0.8), margin: [2, 2, 2, 2] }) as any);
    }
    return outRow;
  });
  return {
    table: { headerRows: rows.length > 1 && rows[0].every(c => c.header) ? 1 : 0, widths: Array(colCount).fill('*'), body },
    layout: {
      hLineWidth: () => 0.5,
      vLineWidth: () => 0.5,
      hLineColor: () => '#888888',
      vLineColor: () => '#888888',
      paddingLeft: () => 3,
      paddingRight: () => 3,
      paddingTop: () => 2,
      paddingBottom: () => 2,
    },
    margin: [0, 2, 0, 8],
    unbreakable: true,
  } as any;
}


export function sanitizeFileName(caseTitle: string, grNumber?: string | null, suffix = ''): string {
  const clean = (s: string) => (s || '')
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  const parts = [clean(caseTitle || 'Document')];
  const gr = clean(grNumber || '');
  const suf = clean(suffix || '');
  if (gr) parts.push(gr);
  if (suf) parts.push(suf);
  return `${parts.filter(Boolean).join('_') || 'Document'}.pdf`;
}

const PRINT_PAGE_SIZES: Record<string, string> = { A4: 'A4', Letter: 'letter', Legal: 'legal' };

export function triggerBrowserPrint(
  elementId?: string,
  options?: { paperSize?: string | null }
): void {
  const pageSize = options?.paperSize ? PRINT_PAGE_SIZES[options.paperSize] : undefined;
  const pageStyle = pageSize ? `<style>@page { size: ${pageSize}; }</style>` : '';
  if (!elementId) { window.print(); return; }
  const element = document.getElementById(elementId);
  if (!element) { window.print(); return; }
  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) { window.print(); return; }
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join('\n');
  printWindow.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Print</title>${styles}${pageStyle}</head><body>${element.outerHTML}</body></html>`);
  printWindow.document.close();
  printWindow.focus();
  const doPrint = () => { try { printWindow.print(); } finally { setTimeout(() => printWindow.close(), 300); } };
  if (printWindow.document.readyState === 'complete') setTimeout(doPrint, 300);
  else printWindow.onload = () => setTimeout(doPrint, 300);
}

function isRichTextEmpty(html?: string | null): boolean {
  if (!html) return true;
  const t = normalizeText(decodeEntities(String(html).replace(/<[^>]*>/g, ' '))).replace(/\s+/g, ' ').trim();
  return t.length === 0;
}
function plainText(html?: string | null): string {
  if (!html) return '';
  if (!/<[a-z][\s\S]*>/i.test(String(html))) return normalizeText(String(html)).trim();
  return normalizeText(decodeEntities(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<[^>]*>/g, ' '))).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
function formatDate(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

function parseBlocksFromElement(root: HTMLElement): Block[] {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[data-pdf-footer], script, style, noscript').forEach(n => n.remove());
  return parseBlocksFromHtml(clone.innerHTML);
}

function collectMetaFromElement(root: HTMLElement): Partial<PdfMeta> {
  const h1 = root.querySelector('h1');
  const title = h1?.textContent?.trim() || document.title || 'Document';
  return { title };
}

export async function exportDigestToPDF(
  elementId: string,
  fileName: string,
  paperSize: 'A4' | 'Letter' | 'Legal' = 'A4',
  meta: PdfMeta = {}
): Promise<void> {
  const element = document.getElementById(elementId) || document.getElementById('digest-printable-document') || document.getElementById('digest-preview');
  if (!element) throw new Error(meta.notFoundMessage || 'Document preview element not found for PDF export');
  const fontName = await ensureFonts();
  activeLineHeight = 1.25;
  const docTitle = (meta.title || collectMetaFromElement(element).title || 'Document').trim();
  const grNumber = meta.grNumber?.trim() || null;
  const footerLabel = (meta.footerLabel || 'LexStudious PH').trim();
  const author = (meta.author || 'LexStudious PH').trim();
  const subject = (meta.subject || 'Document').trim();
  const blocks = parseBlocksFromElement(element);
  if (!blocks.length) throw new Error(meta.emptyMessage || 'The document is empty');

  const content: Content[] = [];
  const pageWidth = contentWidthFor(paperSize);
  const cw = pageWidth - PAGE_MARGINS[0] - PAGE_MARGINS[2];
  const hasHeading = blocks.some(b => b.type === 'heading');
  if (!hasHeading && docTitle) {
    content.push({ text: docTitle, fontSize: 16, bold: true, alignment: 'center', margin: [0, 0, 0, 6] });
    content.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: cw, y2: 0, lineWidth: 0.5, lineColor: '#888888' }], margin: [0, 0, 0, 8] });
  }
  content.push(...blocksToContent(blocks, 10.5, cw));
  content.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: cw, y2: 0, lineWidth: 0.5, lineColor: '#888888' }], margin: [0, 8, 0, 4] });
  content.push({ columns: [{ text: 'Prepared using LexStudious PH', fontSize: 8, color: '#666666' }, { text: `Date generated: ${new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'})}`, fontSize: 8, color: '#666666', alignment: 'right' }] });

  const doc: TDocumentDefinitions = {
    pageSize: PAGE_SIZES[paperSize] || 'A4',
    pageMargins: PAGE_MARGINS,
    defaultStyle: { ...(fontName ? { font: fontName } : {}), fontSize: 10.5, lineHeight: activeLineHeight, color: '#111111' } as any,
    info: { title: docTitle, author, subject, creator: author },
    footer: (currentPage: number, pageCount: number) => ({
      margin: [72, 10, 72, 0],
      columns: [
        { text: footerLabel, fontSize: 8, color: '#666666' },
        { text: `Page ${currentPage} of ${pageCount}`, fontSize: 8, color: '#666666', alignment: 'right' },
      ],
    }),
    header: (currentPage: number) => currentPage > 1 ? ({
      margin: [72, 28, 72, 0],
      columns: [
        { text: docTitle.toUpperCase(), fontSize: 8, color: '#666666' },
        { text: grNumber || '', fontSize: 8, color: '#666666', alignment: 'right' },
      ],
    }) : ({ text: '', margin: [0,0,0,0] }),
    content,
  };

  const pdf = (pdfMake as any).createPdf(doc as any);
  if (!pdf) throw new Error('PDF generator failed to initialize.');

  // Prefer pdfmake's built-in download (handles browser quirks). pdfmake 0.3.x returns a Promise.
  if (typeof pdf.download === 'function') {
    const r = pdf.download(fileName);
    if (r && typeof (r as any).then === 'function') await r;
    return;
  }

  // Fallback: obtain Blob (supports pdfmake 0.3.x Promise API and 0.2.x callback API).
  const blob: Blob = await new Promise<Blob>((resolve, reject) => {
    try {
      if (typeof pdf.getBlob === 'function') {
        if (pdf.getBlob.length === 0) {
          Promise.resolve(pdf.getBlob()).then(resolve, reject);
        } else {
          pdf.getBlob((b: Blob) => resolve(b));
        }
        return;
      }
      if (typeof pdf.getBuffer === 'function') {
        const toBlob = (buf: ArrayBuffer) => new Blob([buf], { type: 'application/pdf' });
        if (pdf.getBuffer.length === 0) {
          Promise.resolve(pdf.getBuffer()).then((buf: ArrayBuffer) => resolve(toBlob(buf)), reject);
        } else {
          pdf.getBuffer((buf: ArrayBuffer) => resolve(toBlob(buf)));
        }
        return;
      }
      reject(new Error('PDF generation is not supported in this environment.'));
    } catch (e) {
      reject(e);
    }
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}


export interface CaseDigestPdfData {
  case_title?: string | null;
  gr_number?: string | null;
  decision_date?: string | null;
  ponente?: string | null;
  petitioner?: string | null;
  respondent?: string | null;
  area_of_law?: string | null;
  related_subject?: string | null;
  source_url?: string | null;
  facts?: string | null;
  procedural_history?: string | null;
  arguments_contentions?: string | null;
  ratio_decidendi?: string | null;
  doctrine?: string | null;
  application_analysis?: string | null;
  disposition?: string | null;
  personal_notes?: string | null;
  template_type?: string | null;
  issues?: Array<{ issue_text?: string | null; ruling_text?: string | null }>;
  authorities?: Array<{
    authority_title?: string | null;
    citation?: string | null;
    authority_type?: string | null;
    relevant_provision?: string | null;
    notes?: string | null;
  }>;
}

interface DigestPdfProfile {
  preferred_paper_size?: string | null;
  preferred_font?: string | null;
  preferred_font_size?: string | null;
  preferred_line_spacing?: string | null;
  hide_empty_sections?: boolean | null;
  include_personal_notes?: boolean | null;
}

function estimateDigestTextLength(digest: CaseDigestPdfData): number {
  const parts: string[] = [
    digest.case_title, digest.gr_number, digest.petitioner, digest.respondent, digest.ponente,
    digest.facts, digest.procedural_history, digest.arguments_contentions, digest.ratio_decidendi,
    digest.doctrine, digest.application_analysis, digest.disposition, digest.personal_notes,
  ].map((v) => plainText(v));
  for (const issue of digest.issues || []) { parts.push(plainText(issue.issue_text)); parts.push(plainText(issue.ruling_text)); }
  for (const auth of digest.authorities || []) { parts.push(plainText(auth.authority_title)); parts.push(plainText(auth.citation)); parts.push(plainText(auth.relevant_provision)); parts.push(plainText(auth.notes)); }
  return parts.join(' ').length;
}

function getAutoTextLayout(digest: CaseDigestPdfData, profile?: DigestPdfProfile | null) {
  const totalChars = estimateDigestTextLength(digest);
  const issueCount = (digest.issues || []).length;
  const authorityCount = (digest.authorities || []).length;
  const density = totalChars + issueCount * 350 + authorityCount * 180;
  const hasExplicitSize = !!profile?.preferred_font_size?.trim();
  const baseSize = Math.max(10, Math.min(16, parseFloat(profile?.preferred_font_size || '11') || 11));
  let bodyFontSize = baseSize;
  let sectionGap = 6;
  let metaFontSize = 9.5;
  let infoFontSize = 9;
  let sectionTitleSize = 10.5;
  if (density > 24000) { bodyFontSize = hasExplicitSize ? Math.max(9.5, baseSize - 0.75) : 9.75; sectionGap = 4; metaFontSize = 8.75; infoFontSize = 8.5; sectionTitleSize = 10; }
  else if (density > 15000) { bodyFontSize = hasExplicitSize ? Math.max(10, baseSize - 0.5) : 10.25; sectionGap = 5; metaFontSize = 9; infoFontSize = 8.75; sectionTitleSize = 10.25; }
  else if (density < 2500) { bodyFontSize = hasExplicitSize ? Math.min(16, baseSize + 0.5) : 11.5; sectionGap = 8; metaFontSize = 10; infoFontSize = 9.25; sectionTitleSize = 11; }
  const titleLen = (digest.case_title || '').trim().length;
  let titleFontSize = 16;
  if (titleLen > 140) titleFontSize = 12.5; else if (titleLen > 100) titleFontSize = 13.5; else if (titleLen > 70) titleFontSize = 14.5; else if (titleLen > 45) titleFontSize = 15.5;
  if (bodyFontSize <= 10 && titleFontSize > 14) titleFontSize -= 0.5;
  if (density > 18000) metaFontSize = Math.min(metaFontSize, 9);
  return { bodyFontSize, titleFontSize, sectionGap, metaFontSize, infoFontSize, sectionTitleSize };
}

function sectionHeading(title: string, size: number, contentWidth?: number): Content[] {
  const lineW = contentWidth || 450;
  return [
    { text: title.toUpperCase(), fontSize: size, bold: true, margin: [0, 2, 0, 2] } as any,
    { canvas: [{ type: 'line', x1: 0, y1: 0, x2: lineW, y2: 0, lineWidth: 0.5, lineColor: '#555555' }], margin: [0, 0, 0, 6] } as any,
  ];
}

function richContent(html: string | null | undefined, baseFontSize: number, indent = 0): Content[] {
  const blocks = parseBlocksFromHtml(html);
  if (!blocks.length) return [];
  const content = blocksToContent(blocks, baseFontSize);
  if (indent > 0) return content.map(c => (typeof c === 'object' && c ? { ...(c as any), margin: [indent + (((c as any).margin?.[0]) || 0), ((c as any).margin?.[1]) || 0, ((c as any).margin?.[2]) || 0, ((c as any).margin?.[3]) || 0] } : c)) as Content[];
  return content;
}

function sectionBlock(title: string, contentHtml: string | null | undefined, baseFontSize: number, sectionTitleSize: number, hideEmpty: boolean, sectionGap: number): Content[] {
  if (hideEmpty && isRichTextEmpty(contentHtml)) return [];
  const out: Content[] = [...sectionHeading(title, sectionTitleSize)];
  if (!isRichTextEmpty(contentHtml)) out.push(...richContent(contentHtml, baseFontSize));
  else out.push({ text: 'No entry provided.', italics: true, color: '#777777', fontSize: Math.max(9, baseFontSize - 1), margin: [4, 0, 0, 2] } as any);
  out.push({ text: ' ', fontSize: 4, margin: [0, 0, 0, sectionGap] });
  return out;
}

export async function exportCaseDigestToPDF(
  digest: CaseDigestPdfData,
  fileName: string,
  paperSize: 'A4' | 'Letter' | 'Legal' = 'A4',
  profile?: DigestPdfProfile | null
): Promise<void> {
  const fontName = await ensureFonts(profile?.preferred_font);
  activeLineHeight = parseLineSpacing(profile?.preferred_line_spacing);
  const layout = getAutoTextLayout(digest, profile);
  const bodyFontSize = layout.bodyFontSize;
  const hideEmpty = !(profile?.hide_empty_sections === false || profile?.hide_empty_sections === 0);
  const title = (digest.case_title || 'Untitled Case').trim();
  const docTitle = title || 'Case Digest';
  const content: Content[] = [];
  const pageWidth = contentWidthFor(paperSize);
  const cw = pageWidth - PAGE_MARGINS[0] - PAGE_MARGINS[2];

  // Masthead
  content.push({ text: 'CASE DIGEST  |  PHILIPPINE JURISPRUDENCE', fontSize: 8.5, color: '#555555', alignment: 'center', margin: [0, 0, 0, 4] });
  content.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: cw, y2: 0, lineWidth: 0.6, lineColor: '#000000' }], margin: [0, 0, 0, 8] });
  content.push({ text: title.toUpperCase(), fontSize: layout.titleFontSize, bold: true, alignment: 'center', margin: [10, 0, 10, 4] });
  if (digest.gr_number?.trim()) content.push({ text: String(digest.gr_number).trim(), fontSize: layout.metaFontSize, alignment: 'center', color: '#333333', margin: [0, 0, 0, 2] });
  const metaParts = [digest.decision_date ? `Promulgated: ${formatDate(digest.decision_date)}` : '', digest.ponente ? `Ponente: ${String(digest.ponente).trim()}` : ''].filter(Boolean);
  if (metaParts.length) content.push({ text: metaParts.join('   |   '), fontSize: layout.metaFontSize, alignment: 'center', color: '#333333', margin: [0, 0, 0, 4] });
  content.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: cw, y2: 0, lineWidth: 1, lineColor: '#000000' }], margin: [0, 0, 0, 1] });
  content.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: cw, y2: 0, lineWidth: 0.4, lineColor: '#000000' }], margin: [0, 0, 0, 8] });

  // Case info block
  const infoRows: Array<[string, string]> = [];
  if (digest.petitioner?.trim()) infoRows.push(['Petitioner / Plaintiff', String(digest.petitioner).trim()]);
  if (digest.respondent?.trim()) infoRows.push(['Respondent / Defendant', String(digest.respondent).trim()]);
  if (digest.area_of_law?.trim() || digest.related_subject?.trim()) {
    const subj = [digest.area_of_law?.trim() || 'General Law', digest.related_subject?.trim() ? `(${String(digest.related_subject).trim()})` : ''].filter(Boolean).join(' ');
    infoRows.push(['Subject / Area of Law', subj]);
  }
  if (digest.decision_date?.trim()) infoRows.push(['Date of Promulgation', formatDate(digest.decision_date)]);
  if (digest.ponente?.trim()) infoRows.push(['Ponente', String(digest.ponente).trim()]);
  if (infoRows.length) {
    content.push({
      table: { widths: [130, '*'], body: infoRows.map(([label, value]) => ([{ text: `${label}:`, bold: true, fontSize: layout.infoFontSize, color: '#333333' }, { text: value, fontSize: layout.infoFontSize }])) },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 2, paddingBottom: () => 2 },
      margin: [0, 0, 0, 6],
    } as any);
  }
  if (digest.source_url?.trim()) content.push({ text: `Source: ${String(digest.source_url).trim()}`, italics: true, fontSize: 8.5, color: '#555555', margin: [0, 0, 0, 6] });

  const isLawStudent = digest.template_type === 'law_student';
  const issues = digest.issues || [];
  const authorities = digest.authorities || [];

  const pushIssues = (label: string) => {
    if (hideEmpty && issues.length === 0) return;
    content.push(...sectionHeading(label, layout.sectionTitleSize));
    if (!issues.length) { content.push({ text: '[No legal issues specified]', italics: true, color: '#777777', fontSize: 9, margin: [4,0,0,2] }); }
    else issues.forEach((iss, idx) => {
      const blocks = parseBlocksFromHtml(iss.issue_text);
      if (blocks.length) {
        const first = blocks[0];
        if (first.type === 'paragraph' || first.type === 'heading' || first.type === 'blockquote') {
          first.runs = [{ text: `${idx + 1}. `, bold: true }, ...(first.runs || [])];
          content.push(...blocksToContent([first, ...blocks.slice(1)], bodyFontSize));
        } else {
          const firstRuns = (first as any).runs || [{ text: plainText(iss.issue_text) || '[No issue text]' }];
          content.push(textNode([{ text: `${idx + 1}. `, bold: true }, ...firstRuns], { fontSize: bodyFontSize, margin: [4,0,0,4], alignment: 'justify' }) as any);
          if (blocks.length > 1) content.push(...blocksToContent(blocks.slice(1), bodyFontSize));
        }
      } else {
        content.push({ text: `${idx + 1}. [No issue text]`, fontSize: bodyFontSize, margin: [4,0,0,4] });
      }
    });
    content.push({ text: ' ', fontSize: 4, margin: [0,0,0, layout.sectionGap] });
  };

  const pushRulings = (label: string) => {
    if (hideEmpty && !issues.some(i => !isRichTextEmpty(i.ruling_text))) return;
    content.push(...sectionHeading(label, layout.sectionTitleSize));
    if (!issues.length) { content.push({ text: '[No ruling specified]', italics: true, color: '#777777', fontSize: 9, margin: [4,0,0,2] }); }
    else issues.forEach((iss, idx) => {
      content.push({ text: `${idx + 1}.`, bold: true, fontSize: bodyFontSize, margin: [0,0,0,2] });
      if (!isRichTextEmpty(iss.ruling_text)) content.push(...richContent(iss.ruling_text, bodyFontSize, 12));
      else content.push({ text: '[No ruling text]', italics: true, color: '#777777', fontSize: bodyFontSize - 0.5, margin: [12,0,0,2] });
      content.push({ text: ' ', fontSize: 2, margin: [0,0,0,2] });
    });
    content.push({ text: ' ', fontSize: 4, margin: [0,0,0, layout.sectionGap] });
  };

  if (isLawStudent) {
    const titleCitation = [digest.case_title ? `Complete Case Title: ${digest.case_title}` : '', digest.gr_number ? `G.R. No.: ${digest.gr_number}` : '', digest.decision_date ? `Date of Promulgation: ${formatDate(digest.decision_date)}` : '', digest.ponente ? `Ponente: ${digest.ponente}` : ''].filter(Boolean).join('\n');
    content.push(...sectionBlock('I. Title and Citation', `<p>${titleCitation.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br/>')}</p>`, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    content.push(...sectionBlock('II. Facts of the Case', digest.facts, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    content.push(...sectionBlock('III. Procedural History', digest.procedural_history, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    content.push(...sectionBlock('IV. Arguments / Contentions of the Parties', digest.arguments_contentions, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    pushIssues('V. Issues');
    pushRulings('VI. Ruling');
    content.push(...sectionBlock('VII. Ratio Decidendi / Legal Doctrines', digest.ratio_decidendi, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    if (!hideEmpty || !isRichTextEmpty(digest.disposition)) content.push(...sectionBlock('Disposition / Fallo', digest.disposition, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
  } else {
    content.push(...sectionBlock('I. Statement of Facts', digest.facts, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    if (!hideEmpty || !isRichTextEmpty(digest.procedural_history)) content.push(...sectionBlock('II. Procedural History', digest.procedural_history, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    const hasPH = !isRichTextEmpty(digest.procedural_history);
    const issueTitle = hasPH ? 'III. Issues & Ruling' : 'II. Issues & Ruling';
    if (!hideEmpty || issues.length > 0) {
      content.push(...sectionHeading(issueTitle, layout.sectionTitleSize));
      if (!issues.length) content.push({ text: '[No legal issues specified]', italics: true, color: '#777777', fontSize: 9, margin: [4,0,0,2] });
      else issues.forEach((iss, idx) => {
        const issueRuns = cleanRuns(parseInline(new DOMParser().parseFromString(`<div>${sanitizeRichHtml(String(iss.issue_text || ''))}</div>`, 'text/html').body, {}));
        content.push(textNode([{ text: `ISSUE ${idx + 1}: `, bold: true }, ...(issueRuns.length ? issueRuns : [{ text: '[No issue text]', italic: true }])], { fontSize: 9.5, margin: [4,0,0,2], alignment: 'justify' }) as any);
        content.push({ text: 'RULING:', bold: true, fontSize: 8.5, color: '#555555', margin: [14,0,0,2] });
        if (!isRichTextEmpty(iss.ruling_text)) content.push(...richContent(iss.ruling_text, bodyFontSize, 14));
        else content.push({ text: '[No ruling text]', italics: true, color: '#777777', fontSize: 9, margin: [14,0,0,2] });
        content.push({ text: ' ', fontSize: 2, margin: [0,0,0,4] });
      });
      content.push({ text: ' ', fontSize: 4, margin: [0,0,0, layout.sectionGap] });
    }
    if (!hideEmpty || !isRichTextEmpty(digest.ratio_decidendi)) content.push(...sectionBlock('Ratio Decidendi (Legal Reasoning)', digest.ratio_decidendi, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    if (!hideEmpty || !isRichTextEmpty(digest.doctrine)) content.push(...sectionBlock('Legal Doctrine / Syllabi', digest.doctrine, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    if (!hideEmpty || !isRichTextEmpty(digest.application_analysis)) content.push(...sectionBlock('Application & Legal Analysis', digest.application_analysis, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
    if (!hideEmpty || !isRichTextEmpty(digest.disposition)) content.push(...sectionBlock('Final Court Disposition', digest.disposition, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap));
  }

  // Authorities
  if (!hideEmpty || authorities.length > 0) {
    content.push(...sectionHeading('LEGAL BASIS / AUTHORITIES CITED', layout.sectionTitleSize));
    if (authorities.length) {
      authorities.forEach((a, i) => {
        const head = [a.authority_title || 'Untitled authority', a.citation ? `- ${a.citation}` : '', a.authority_type ? `(${a.authority_type})` : ''].filter(Boolean).join(' ');
        content.push({ text: `${i + 1}. ${head}`, fontSize: 9.5, margin: [4, 0, 0, 2] });
        if (!isRichTextEmpty(a.relevant_provision)) content.push(...richContent(a.relevant_provision, 9.2, 14));
        if (a.notes?.trim()) content.push({ text: `Note: ${String(a.notes).trim()}`, italics: true, fontSize: 9, color: '#555555', margin: [14, 0, 0, 2] });
        content.push({ text: ' ', fontSize: 2, margin: [0,0,0,2] });
      });
    } else {
      content.push({ text: 'No entry provided.', italics: true, color: '#777777', fontSize: 9.5, margin: [4,0,0,2] });
    }
    content.push({ text: ' ', fontSize: 4, margin: [0,0,0, layout.sectionGap] });
  }

  // Personal notes
  if (profile?.include_personal_notes !== false && !isRichTextEmpty(digest.personal_notes)) {
    const noteBlocks = parseBlocksFromHtml(digest.personal_notes);
    content.push({
      table: { widths: ['*'], body: [[{ stack: [{ text: 'PERSONAL NOTES / EXAM REMINDERS', bold: true, fontSize: 9, margin: [0,0,0,4], color: '#333333' }, ...blocksToContent(noteBlocks, 9)] as any, margin: [4,4,4,4] }]] },
      layout: { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => '#bbbbbb', vLineColor: () => '#bbbbbb', fillColor: () => '#fcfcfa' },
      margin: [0, 2, 0, 6],
      unbreakable: true,
    } as any);
  }

  // End mark
  content.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: cw, y2: 0, lineWidth: 0.4, lineColor: '#888888' }], margin: [0, 6, 0, 4] });
  content.push({ columns: [{ text: 'Prepared using LexStudious PH', fontSize: 8, color: '#666666' }, { text: `Date generated: ${new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'})}`, fontSize: 8, color: '#666666', alignment: 'right' }] });

  const doc: TDocumentDefinitions = {
    pageSize: PAGE_SIZES[paperSize] || 'A4',
    pageMargins: PAGE_MARGINS,
    defaultStyle: { ...(fontName ? { font: fontName } : {}), fontSize: bodyFontSize, lineHeight: activeLineHeight, color: '#111111' } as any,
    info: { title: docTitle, author: 'LexStudious PH', subject: 'Case Digest', creator: 'LexStudious PH' },
    footer: (currentPage: number, pageCount: number) => ({
      margin: [72, 10, 72, 0],
      columns: [
        { text: 'LexStudious PH  |  Case Digest', fontSize: 8, color: '#666666' },
        { text: `Page ${currentPage} of ${pageCount}`, fontSize: 8, color: '#666666', alignment: 'right' },
      ],
    }),
    header: (currentPage: number) => currentPage > 1 ? ({
      margin: [72, 28, 72, 0],
      stack: [
        { columns: [{ text: docTitle.toUpperCase(), fontSize: 8, color: '#666666' }, { text: (digest.gr_number || '').trim(), fontSize: 8, color: '#666666', alignment: 'right' }] },
        { canvas: [{ type: 'line', x1: 0, y1: 0, x2: cw, y2: 0, lineWidth: 0.4, lineColor: '#aaaaaa' }], margin: [0, 2, 0, 0] } as any,
      ],
    }) : ({ text: '', margin: [0, 0, 0, 0] }),
    content,
  };

  const pdf = (pdfMake as any).createPdf(doc as any);
  if (!pdf) throw new Error('PDF generator failed to initialize.');

  // Prefer pdfmake's built-in download (handles browser quirks). pdfmake 0.3.x returns a Promise.
  if (typeof pdf.download === 'function') {
    const r = pdf.download(fileName);
    if (r && typeof (r as any).then === 'function') await r;
    return;
  }

  // Fallback: obtain Blob (supports pdfmake 0.3.x Promise API and 0.2.x callback API).
  const blob: Blob = await new Promise<Blob>((resolve, reject) => {
    try {
      if (typeof pdf.getBlob === 'function') {
        if (pdf.getBlob.length === 0) {
          Promise.resolve(pdf.getBlob()).then(resolve, reject);
        } else {
          pdf.getBlob((b: Blob) => resolve(b));
        }
        return;
      }
      if (typeof pdf.getBuffer === 'function') {
        const toBlob = (buf: ArrayBuffer) => new Blob([buf], { type: 'application/pdf' });
        if (pdf.getBuffer.length === 0) {
          Promise.resolve(pdf.getBuffer()).then((buf: ArrayBuffer) => resolve(toBlob(buf)), reject);
        } else {
          pdf.getBuffer((buf: ArrayBuffer) => resolve(toBlob(buf)));
        }
        return;
      }
      reject(new Error('PDF generation is not supported in this environment.'));
    } catch (e) {
      reject(e);
    }
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
