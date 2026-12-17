/* Text-based PDF export (no screenshots/canvas). */
import jsPDF from 'jspdf';

const PAGE_FORMATS: Record<'A4' | 'Letter' | 'Legal', [number, number]> = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
};

const PAGE_MARGIN_X_MM = 25.4;
const PAGE_MARGIN_Y_MM = 25.4;
const HEADER_FONT_SIZE = 8;
const FOOTER_FONT_SIZE = 8;

interface PdfMeta {
  title?: string;
  grNumber?: string | null;
  subject?: string;
  author?: string;
  footerLabel?: string;
  notFoundMessage?: string;
  emptyMessage?: string;
}

type InlineStyle = { bold?: boolean; italic?: boolean; underline?: boolean };
type InlineRun = InlineStyle & { text: string; link?: string };
type Block =
  | { type: 'heading'; level: 1 | 2 | 3; runs: InlineRun[]; align?: 'left' | 'center' | 'right' | 'justify' }
  | { type: 'paragraph'; runs: InlineRun[]; align?: 'left' | 'center' | 'right' | 'justify'; indent?: number }
  | { type: 'list-item'; runs: InlineRun[]; ordered: boolean; index: number; level: number }
  | { type: 'blockquote'; runs: InlineRun[] }
  | { type: 'table'; rows: TableCell[][] }
  | { type: 'hr' }
  | { type: 'spacer'; size?: number };
type TableCell = { runs: InlineRun[]; header?: boolean };

type FontKey = 'normal' | 'bold' | 'italic' | 'bolditalic';
const FONT_NAME = 'NotoSans';
const FONT_FILES: Record<FontKey, string> = {
  normal: 'NotoSans-Regular.ttf',
  bold: 'NotoSans-Bold.ttf',
  italic: 'NotoSans-Italic.ttf',
  bolditalic: 'NotoSans-BoldItalic.ttf',
};

let fontLoadPromise: Promise<void> | null = null;
let fontsLoaded = false;
const fontCache: Partial<Record<FontKey, string>> = {};

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

async function ensureFonts(pdf: jsPDF): Promise<boolean> {
  if (!fontLoadPromise) {
    fontLoadPromise = (async () => {
      const entries = Object.entries(FONT_FILES) as [FontKey, string][];
      await Promise.all(entries.map(async ([key, file]) => {
        try {
          const url = `${(import.meta as any).env?.BASE_URL || '/'}fonts/${file}`;
          const res = await fetch(url);
          if (!res.ok) return;
          fontCache[key] = arrayBufferToBase64(await res.arrayBuffer());
        } catch { /* fallback */ }
      }));
      fontsLoaded = !!(fontCache.normal && fontCache.bold && fontCache.italic && fontCache.bolditalic);
    })();
  }
  await fontLoadPromise;
  let ok = true;
  (Object.keys(FONT_FILES) as FontKey[]).forEach((key) => {
    const b64 = fontCache[key];
    if (!b64) { ok = false; return; }
    const file = FONT_FILES[key];
    const style = key === 'normal' ? 'normal' : key;
    try {
      pdf.addFileToVFS(file, b64);
      pdf.addFont(file, FONT_NAME, style, 'Identity-H');
    } catch { ok = false; }
  });
  return ok && fontsLoaded;
}

function setFont(pdf: jsPDF, style: FontKey, useUnicode: boolean) {
  if (useUnicode) pdf.setFont(FONT_NAME, style === 'normal' ? 'normal' : style);
  else pdf.setFont('helvetica', style === 'normal' ? 'normal' : style);
}

function decodeEntities(text: string): string {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(`<!doctype html><body>${text}`, 'text/html');
    return doc.body.textContent || '';
  }
  return text.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function normalizeText(s: string): string {
  return (s || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(/\r\n?/g, '\n');
}

function cleanRuns(runs: InlineRun[]): InlineRun[] {
  const out: InlineRun[] = [];
  for (const r of runs) {
    const text = normalizeText(r.text).replace(/[ \t]+/g, ' ');
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic && !!last.underline === !!r.underline && last.link === r.link) {
      last.text += text;
    } else out.push({ ...r, text });
  }
  // trim edges
  if (out.length) { out[0].text = out[0].text.replace(/^\s+/, ''); out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, ''); }
  return out.filter(r => r.text.length > 0);
}

function textFromRuns(runs: InlineRun[]): string {
  return runs.map(r => r.text).join('');
}

function hasVisibleText(runs: InlineRun[]): boolean {
  return textFromRuns(runs).trim().length > 0;
}

function getAlign(el: Element): 'left' | 'center' | 'right' | 'justify' | undefined {
  const style = (el.getAttribute('style') || '').toLowerCase();
  const m = style.match(/text-align\s*:\s*(left|center|right|justify)/);
  if (m) return m[1] as any;
  const align = (el.getAttribute('align') || '').toLowerCase();
  if (align === 'left' || align === 'center' || align === 'right' || align === 'justify') return align;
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
  };
  const nextLink = tag === 'a' ? (el.getAttribute('href') || link) : link;
  const runs: InlineRun[] = [];
  el.childNodes.forEach((child) => runs.push(...parseInline(child, next, nextLink)));
  return runs;
}

function parseBlocksFromHtml(html?: string | null): Block[] {
  if (!html || !String(html).trim()) return [];
  const raw = String(html).trim();
  // plain text
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    return raw.split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => ({ type: 'paragraph', runs: [{ text: p }] }));
  }
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${raw}</body>`, 'text/html');
  const body = doc.body;
  const blocks: Block[] = [];

  const pushParagraphFromRuns = (runs: InlineRun[], align?: any, indent?: number) => {
    // split on newlines into separate paragraphs
    const parts: InlineRun[][] = [[]];
    for (const r of runs) {
      const segs = r.text.split('\n');
      segs.forEach((seg, i) => {
        if (i > 0) parts.push([]);
        if (seg) parts[parts.length - 1].push({ ...r, text: seg });
      });
    }
    for (const part of parts) {
      const cleaned = cleanRuns(part);
      if (hasVisibleText(cleaned)) blocks.push({ type: 'paragraph', runs: cleaned, align, indent });
    }
  };

  const walkList = (listEl: Element, ordered: boolean, level: number) => {
    let idx = 0;
    Array.from(listEl.children).forEach((li) => {
      if (li.tagName.toLowerCase() !== 'li') return;
      idx += 1;
      // separate nested lists
      const nested: Element[] = [];
      const clone = li.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('ul,ol').forEach(n => { nested.push(n); n.remove(); });
      const runs = cleanRuns(parseInline(clone, {}));
      if (hasVisibleText(runs)) blocks.push({ type: 'list-item', runs, ordered, index: idx, level });
      nested.forEach(n => walkList(n, n.tagName.toLowerCase() === 'ol', level + 1));
      // also detect nested lists that were direct children in original structure
      Array.from(li.children).forEach(ch => {
        const t = ch.tagName.toLowerCase();
        if (t === 'ul' || t === 'ol') walkList(ch, t === 'ol', level + 1);
      });
    });
  };

  const parseTable = (table: Element): Block | null => {
    const rows: TableCell[][] = [];
    table.querySelectorAll('tr').forEach((tr) => {
      const cells: TableCell[] = [];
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
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const runs = cleanRuns(parseInline(el, {}));
      if (hasVisibleText(runs)) blocks.push({ type: 'heading', level: tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3, runs, align: getAlign(el) });
      return;
    }
    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
      // if contains block children, recurse
      const blockChildren = Array.from(el.children).filter(c => ['p','div','section','article','ul','ol','table','blockquote','h1','h2','h3','h4','h5','h6','hr','pre'].includes(c.tagName.toLowerCase()));
      if (blockChildren.length > 0) {
        // emit inline-leading text if any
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
    if (tag === 'blockquote') {
      const runs = cleanRuns(parseInline(el, {}));
      if (hasVisibleText(runs)) blocks.push({ type: 'blockquote', runs });
      return;
    }
    if (tag === 'pre') {
      const text = normalizeText(el.textContent || '');
      text.split('\n').forEach(line => { if (line.trim()) blocks.push({ type: 'paragraph', runs: [{ text: line }] }); });
      return;
    }
    if (tag === 'table') { const t = parseTable(el); if (t) blocks.push(t); return; }
    if (tag === 'hr') { blocks.push({ type: 'hr' }); return; }
    if (tag === 'br') return;
    // fallback: treat as paragraph/container
    const blockChildren = Array.from(el.children).filter(c => ['p','div','section','article','ul','ol','table','blockquote','h1','h2','h3','h4','h5','h6','hr','pre'].includes(c.tagName.toLowerCase()));
    if (blockChildren.length) { Array.from(el.children).forEach(c => processElement(c)); return; }
    const runs = cleanRuns(parseInline(el, {}));
    if (hasVisibleText(runs)) pushParagraphFromRuns(runs, getAlign(el));
  };

  Array.from(body.childNodes).forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = normalizeText(node.nodeValue || '').trim();
      if (t) blocks.push({ type: 'paragraph', runs: [{ text: t }] });
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) processElement(node as Element);
  });

  // fallback: if nothing parsed (e.g. just inline nodes)
  if (!blocks.length) {
    const runs = cleanRuns(parseInline(body, {}));
    if (hasVisibleText(runs)) pushParagraphFromRuns(runs);
  }
  return blocks;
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

function mm(n: number) { return n; }

class PdfWriter {
  pdf: jsPDF;
  pageWidth: number;
  pageHeight: number;
  marginX: number;
  marginTop: number;
  marginBottom: number;
  contentWidth: number;
  y: number;
  useUnicode = false;
  fontName = 'helvetica';

  constructor(paperSize: 'A4' | 'Letter' | 'Legal' = 'A4') {
    const [pw, ph] = PAGE_FORMATS[paperSize] || PAGE_FORMATS.A4;
    this.pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [pw, ph], compress: true });
    this.pageWidth = pw; this.pageHeight = ph;
    this.marginX = PAGE_MARGIN_X_MM;
    this.marginTop = PAGE_MARGIN_Y_MM + 8;
    this.marginBottom = PAGE_MARGIN_Y_MM + 10;
    this.contentWidth = pw - this.marginX * 2;
    this.y = this.marginTop;
  }

  async initFonts() {
    this.useUnicode = await ensureFonts(this.pdf);
    this.fontName = this.useUnicode ? FONT_NAME : 'helvetica';
  }

  setFont(style: FontKey, size: number, color = 0) {
    setFont(this.pdf, style, this.useUnicode);
    this.pdf.setFontSize(size);
    this.pdf.setTextColor(color);
  }

  ensureSpace(needed: number) {
    if (this.y + needed <= this.pageHeight - this.marginBottom) return;
    this.pdf.addPage();
    this.y = this.marginTop;
  }

  lineHeight(size: number, mult = 1.4) { return size * 0.3528 * mult; }

  splitRunsToLines(runs: InlineRun[], maxWidth: number, fontSize: number): InlineRun[][] {
    const lines: InlineRun[][] = [[]];
    let lineWidth = 0;
    const pushToken = (token: string, style: InlineRun, isSpace: boolean) => {
      if (!token) return;
      this.setFont(styleToKey(style), fontSize, 0);
      const w = this.pdf.getTextWidth(token);
      if (!isSpace && lineWidth + w > maxWidth && lineWidth > 0) {
        // new line
        lines.push([]);
        lineWidth = 0;
        // trim leading spaces on new line
        token = token.replace(/^\s+/, '');
        if (!token) return;
      }
      // if still too big (single long token), hard break
      if (this.pdf.getTextWidth(token) > maxWidth && !isSpace) {
        let rest = token;
        while (rest) {
          let cut = rest.length;
          while (cut > 1 && this.pdf.getTextWidth(rest.slice(0, cut)) > maxWidth) cut--;
          const chunk = rest.slice(0, cut);
          const last = lines[lines.length - 1];
          last.push({ ...style, text: chunk });
          rest = rest.slice(cut);
          if (rest) { lines.push([]); lineWidth = 0; }
          else { lineWidth = this.pdf.getTextWidth(chunk); }
        }
        return;
      }
      const lastLine = lines[lines.length - 1];
      const lastRun = lastLine[lastLine.length - 1];
      if (lastRun && !!lastRun.bold === !!style.bold && !!lastRun.italic === !!style.italic && !!lastRun.underline === !!style.underline && lastRun.link === style.link) {
        lastRun.text += token;
      } else {
        lastLine.push({ ...style, text: token });
      }
      lineWidth += w;
    };

    for (const run of cleanRuns(runs)) {
      const parts = run.text.split(/(\s+)/);
      for (const part of parts) {
        if (!part) continue;
        const isSpace = /^\s+$/.test(part);
        // avoid leading space at line start
        if (isSpace && lineWidth === 0) continue;
        pushToken(part, run, isSpace);
      }
    }
    // trim trailing spaces
    return lines.map(line => {
      if (!line.length) return line;
      const last = line[line.length - 1];
      last.text = last.text.replace(/\s+$/, '');
      return line.filter(r => r.text);
    }).filter(line => line.length > 0);
  }

  drawRunsLine(line: InlineRun[], x: number, y: number, maxWidth: number, fontSize: number, align: 'left'|'center'|'right'|'justify', isLastLine: boolean) {
    const lineTextWidth = line.reduce((sum, r) => { this.setFont(styleToKey(r), fontSize, 0); return sum + this.pdf.getTextWidth(r.text); }, 0);
    let startX = x;
    let extraSpace = 0;
    if (align === 'center') startX = x + (maxWidth - lineTextWidth) / 2;
    else if (align === 'right') startX = x + (maxWidth - lineTextWidth);
    else if (align === 'justify' && !isLastLine) {
      const spaces = line.reduce((n, r) => n + (r.text.match(/ /g) || []).length, 0);
      if (spaces > 0 && lineTextWidth < maxWidth) extraSpace = (maxWidth - lineTextWidth) / spaces;
    }
    let cursor = startX;
    for (const run of line) {
      this.setFont(styleToKey(run), fontSize, 0);
      if (extraSpace > 0 && run.text.includes(' ')) {
        // draw word by word
        const parts = run.text.split(/( )/);
        for (const part of parts) {
          if (!part) continue;
          this.pdf.text(part, cursor, y);
          const w = this.pdf.getTextWidth(part);
          cursor += w + (part === ' ' ? extraSpace : 0);
        }
      } else {
        this.pdf.text(run.text, cursor, y);
        cursor += this.pdf.getTextWidth(run.text);
      }
      if (run.underline) {
        const w = this.pdf.getTextWidth(run.text);
        const uy = y + 0.35;
        this.pdf.setDrawColor(0);
        this.pdf.setLineWidth(Math.max(0.1, fontSize * 0.02));
        // approximate underline under full run (not perfect for justified but ok)
        const runW = extraSpace > 0 && run.text.includes(' ') ? (w + extraSpace * ((run.text.match(/ /g)||[]).length)) : w;
        this.pdf.line(cursor - runW, uy, cursor, uy);
      }
    }
  }

  writeParagraph(runs: InlineRun[], opts?: { size?: number; color?: number; align?: 'left'|'center'|'right'|'justify'; indent?: number; lineHeightMult?: number; spaceAfter?: number; style?: FontKey; }) {
    const size = opts?.size ?? 10.5;
    const align = opts?.align ?? 'left';
    const indent = opts?.indent ?? 0;
    const maxWidth = this.contentWidth - indent;
    const lh = this.lineHeight(size, opts?.lineHeightMult ?? 1.45);
    const styledRuns = cleanRuns(runs).map(r => ({ ...r, bold: r.bold || opts?.style === 'bold' || opts?.style === 'bolditalic', italic: r.italic || opts?.style === 'italic' || opts?.style === 'bolditalic' }));
    if (!styledRuns.length) { this.y += lh * 0.5; return; }
    const lines = this.splitRunsToLines(styledRuns, maxWidth, size);
    for (let i = 0; i < lines.length; i++) {
      this.ensureSpace(lh + 1);
      this.pdf.setTextColor(opts?.color ?? 0);
      this.drawRunsLine(lines[i], this.marginX + indent, this.y, maxWidth, size, align, i === lines.length - 1);
      this.y += lh;
    }
    this.y += (opts?.spaceAfter ?? 1.2);
  }

  writeHeading(textOrRuns: string | InlineRun[], level: 1|2|3, align?: 'left'|'center'|'right'|'justify') {
    const runs = typeof textOrRuns === 'string' ? [{ text: textOrRuns, bold: true }] : textOrRuns.map(r => ({ ...r, bold: true }));
    const size = level === 1 ? 15 : level === 2 ? 12.5 : 11;
    this.ensureSpace(this.lineHeight(size, 1.3) + 6);
    this.writeParagraph(runs, { size, align: align || 'left', lineHeightMult: 1.3, spaceAfter: 1.5 });
  }

  drawHr() {
    this.ensureSpace(4);
    this.pdf.setDrawColor(120);
    this.pdf.setLineWidth(0.2);
    this.pdf.line(this.marginX, this.y, this.pageWidth - this.marginX, this.y);
    this.y += 3;
  }
}


function styleToKey(s: InlineStyle): FontKey {
  if (s.bold && s.italic) return 'bolditalic';
  if (s.bold) return 'bold';
  if (s.italic) return 'italic';
  return 'normal';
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

export function triggerBrowserPrint(elementId?: string): void {
  if (!elementId) { window.print(); return; }
  const element = document.getElementById(elementId);
  if (!element) { window.print(); return; }
  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) { window.print(); return; }
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join('\n');
  printWindow.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Print</title>${styles}</head><body>${element.outerHTML}</body></html>`);
  printWindow.document.close();
  printWindow.focus();
  const doPrint = () => { try { printWindow.print(); } finally { setTimeout(() => printWindow.close(), 300); } };
  if (printWindow.document.readyState === 'complete') setTimeout(doPrint, 300);
  else printWindow.onload = () => setTimeout(doPrint, 300);
}

function renderBlocks(writer: PdfWriter, blocks: Block[], baseSize: number, color = 0) {
  for (const block of blocks) {
    if (block.type === 'heading') {
      const size = block.level === 1 ? baseSize + 4 : block.level === 2 ? baseSize + 2 : baseSize + 0.5;
      writer.ensureSpace(writer.lineHeight(size, 1.3) + 4);
      writer.writeParagraph(block.runs.map(r => ({ ...r, bold: true })), { size, align: block.align || 'left', lineHeightMult: 1.3, spaceAfter: 1.8, color });
    } else if (block.type === 'paragraph') {
      writer.writeParagraph(block.runs, { size: baseSize, align: block.align || 'justify', lineHeightMult: 1.45, spaceAfter: 1.4, color });
    } else if (block.type === 'list-item') {
      const indent = 4 + block.level * 6;
      const bullet = block.ordered ? `${block.index}. ` : '- ';
      const runs: InlineRun[] = [{ text: bullet }, ...block.runs];
      writer.writeParagraph(runs, { size: baseSize, align: 'left', indent, lineHeightMult: 1.45, spaceAfter: 0.8, color });
    } else if (block.type === 'blockquote') {
      const x = writer.marginX + 4;
      const startY = writer.y - 2;
      writer.writeParagraph(block.runs, { size: baseSize - 0.2, align: 'left', indent: 8, lineHeightMult: 1.45, spaceAfter: 1.5, color: 50 });
      writer.pdf.setDrawColor(160);
      writer.pdf.setLineWidth(0.6);
      writer.pdf.line(x, startY, x, writer.y - 1.5);
    } else if (block.type === 'hr') {
      writer.drawHr();
    } else if (block.type === 'spacer') {
      writer.y += (block.size || 2);
    } else if (block.type === 'table') {
      renderTable(writer, block.rows, baseSize);
    }
  }
}

function renderTable(writer: PdfWriter, rows: TableCell[][], baseSize: number) {
  if (!rows.length) return;
  const colCount = Math.max(...rows.map(r => r.length), 1);
  const colWidth = writer.contentWidth / colCount;
  const cellPadX = 1.5;
  const cellPadY = 1.5;
  const fontSize = Math.max(8.5, baseSize - 0.8);
  const lh = writer.lineHeight(fontSize, 1.3);

  // compute row heights
  const rowHeights = rows.map((row) => {
    let maxH = lh + cellPadY * 2;
    for (let c = 0; c < colCount; c++) {
      const cell = row[c] || { runs: [{ text: '' }] };
      const lines = writer.splitRunsToLines(cleanRuns(cell.runs), colWidth - cellPadX * 2, fontSize);
      const h = Math.max(1, lines.length) * lh + cellPadY * 2;
      if (h > maxH) maxH = h;
    }
    return maxH;
  });

  rows.forEach((row, rIdx) => {
    const rowH = rowHeights[rIdx];
    // page break: if row doesn't fit and it's not absurdly tall, move to next page
    if (writer.y + rowH > writer.pageHeight - writer.marginBottom) {
      if (rowH < (writer.pageHeight - writer.marginTop - writer.marginBottom) * 0.6) {
        writer.pdf.addPage();
        writer.y = writer.marginTop;
      } else {
        // tall row: allow it to start at top of fresh page; will overflow but better than nothing
        if (writer.y > writer.marginTop + 2) { writer.pdf.addPage(); writer.y = writer.marginTop; }
      }
    }

    // draw cells
    for (let c = 0; c < colCount; c++) {
      const cell = row[c] || { runs: [{ text: '' }] };
      const x = writer.marginX + c * colWidth;
      const y = writer.y;
      // background for header
      if (cell.header || rIdx === 0 && rows.length > 1 && rows[0].every(cc => cc.header)) {
        writer.pdf.setFillColor(245, 245, 245);
        writer.pdf.rect(x, y, colWidth, rowH, 'F');
      }
      writer.pdf.setDrawColor(120);
      writer.pdf.setLineWidth(0.15);
      writer.pdf.rect(x, y, colWidth, rowH);
      const lines = writer.splitRunsToLines(cleanRuns(cell.runs.length ? cell.runs : [{ text: ' ' }]), colWidth - cellPadX * 2, fontSize);
      let ty = y + cellPadY + fontSize * 0.3528;
      for (const line of lines) {
        if (ty > y + rowH - cellPadY + 0.5) break;
        const styled = cell.header ? line.map(r => ({ ...r, bold: true })) : line;
        writer.pdf.setTextColor(0);
        writer.drawRunsLine(styled, x + cellPadX, ty, colWidth - cellPadX * 2, fontSize, 'left', true);
        ty += lh;
      }
    }
    writer.y += rowH;
  });
  writer.y += 2;
}

function drawHeaderFooter(writer: PdfWriter, meta: { title: string; grNumber?: string | null; footerLabel: string }, pageNumber: number, total: number) {
  const { pdf, marginX, pageWidth, pageHeight, contentWidth } = writer;
  setFont(pdf, 'normal', writer.useUnicode);
  pdf.setFontSize(HEADER_FONT_SIZE);
  pdf.setTextColor(90);
  if (pageNumber > 1) {
    const title = (meta.title || 'Document').trim();
    const maxW = contentWidth - 55;
    let t = title;
    while (t && pdf.getTextWidth(t) > maxW) t = t.slice(0, -1);
    if (t && t !== title) t = t.trimEnd() + '...';
    if (t) pdf.text(t.toUpperCase(), marginX, PAGE_MARGIN_Y_MM - 9);
    const gr = (meta.grNumber || '').trim();
    if (gr) pdf.text(gr, pageWidth - marginX, PAGE_MARGIN_Y_MM - 9, { align: 'right' });
    pdf.setDrawColor(170); pdf.setLineWidth(0.2);
    pdf.line(marginX, PAGE_MARGIN_Y_MM - 5, pageWidth - marginX, PAGE_MARGIN_Y_MM - 5);
  }
  pdf.setDrawColor(170); pdf.setLineWidth(0.2);
  pdf.line(marginX, pageHeight - PAGE_MARGIN_Y_MM + 5, pageWidth - marginX, pageHeight - PAGE_MARGIN_Y_MM + 5);
  setFont(pdf, 'normal', writer.useUnicode);
  pdf.setFontSize(FOOTER_FONT_SIZE);
  pdf.setTextColor(90);
  pdf.text(meta.footerLabel, marginX, pageHeight - PAGE_MARGIN_Y_MM + 9);
  pdf.text(`Page ${pageNumber} of ${total}`, pageWidth - marginX, pageHeight - PAGE_MARGIN_Y_MM + 9, { align: 'right' });
  pdf.setTextColor(0);
}


function parseBlocksFromElement(root: HTMLElement): Block[] {
  // Use the same HTML parsing by serializing the element's relevant content.
  // Prefer the rich content inside; fall back to outerHTML.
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
  const element =
    document.getElementById(elementId) ||
    document.getElementById('digest-printable-document') ||
    document.getElementById('digest-preview');
  if (!element) {
    throw new Error(meta.notFoundMessage || 'Document preview element not found for PDF export');
  }

  const writer = new PdfWriter(paperSize);
  await writer.initFonts();

  const docTitle = (meta.title || collectMetaFromElement(element).title || 'Document').trim();
  const grNumber = meta.grNumber?.trim() || null;
  const footerLabel = (meta.footerLabel || 'LexStudious PH').trim();
  const author = (meta.author || 'LexStudious PH').trim();
  const subject = (meta.subject || 'Document').trim();

  writer.pdf.setProperties({ title: docTitle, subject, author, creator: author });

  // Render the element content as structured text blocks.
  // We parse section-by-section to preserve headings/paragraphs/tables/lists.
  const blocks = parseBlocksFromElement(element);
  if (!blocks.length) throw new Error(meta.emptyMessage || 'The document is empty');

  // If element has no obvious h1 heading in parsed blocks, add title.
  const hasHeading = blocks.some(b => b.type === 'heading');
  if (!hasHeading && docTitle) {
    writer.writeParagraph([{ text: docTitle, bold: true }], { size: 16, align: 'center', lineHeightMult: 1.3, spaceAfter: 2 });
    writer.drawHr();
  }

  renderBlocks(writer, blocks, 10.5, 0);

  // End mark
  writer.ensureSpace(10);
  writer.pdf.setDrawColor(120); writer.pdf.setLineWidth(0.2);
  writer.pdf.line(writer.marginX, writer.y, writer.pageWidth - writer.marginX, writer.y);
  writer.y += 4;
  writer.setFont('normal', 8, 90);
  writer.pdf.text('Prepared using LexStudious PH', writer.marginX, writer.y);
  writer.pdf.text(`Date generated: ${new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'})}`, writer.pageWidth - writer.marginX, writer.y, { align: 'right' });

  const total = writer.pdf.getNumberOfPages();
  for (let i = 1; i <= total; i++) { writer.pdf.setPage(i); drawHeaderFooter(writer, { title: docTitle, grNumber, footerLabel }, i, total); }
  writer.pdf.save(fileName);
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
  const baseSize = Math.max(10, Math.min(13, parseFloat(profile?.preferred_font_size || '11') || 11));
  let bodyFontSize = baseSize;
  let lineHeight = 1.45;
  let titleFontSize = 16;
  let sectionGap = 2.5;
  let metaFontSize = 9.5;
  let infoFontSize = 9;
  let sectionTitleSize = 10.5;
  if (density > 24000) { bodyFontSize = hasExplicitSize ? Math.max(9.5, baseSize - 0.75) : 9.75; lineHeight = 1.32; sectionGap = 1.8; metaFontSize = 8.75; infoFontSize = 8.5; sectionTitleSize = 10; }
  else if (density > 15000) { bodyFontSize = hasExplicitSize ? Math.max(10, baseSize - 0.5) : 10.25; lineHeight = 1.38; sectionGap = 2.1; metaFontSize = 9; infoFontSize = 8.75; sectionTitleSize = 10.25; }
  else if (density < 2500) { bodyFontSize = hasExplicitSize ? Math.min(12.5, baseSize + 0.5) : 11.5; lineHeight = 1.55; sectionGap = 3; metaFontSize = 10; infoFontSize = 9.25; sectionTitleSize = 11; }
  const titleLen = (digest.case_title || '').trim().length;
  if (titleLen > 140) titleFontSize = 12.5; else if (titleLen > 100) titleFontSize = 13.5; else if (titleLen > 70) titleFontSize = 14.5; else if (titleLen > 45) titleFontSize = 15.5;
  if (bodyFontSize <= 10 && titleFontSize > 14) titleFontSize -= 0.5;
  if (density > 18000) metaFontSize = Math.min(metaFontSize, 9);
  return { bodyFontSize, lineHeight, titleFontSize, sectionGap, metaFontSize, infoFontSize, sectionTitleSize };
}

function renderRichContent(writer: PdfWriter, html: string | null | undefined, baseSize: number, opts?: { indent?: number }) {
  const blocks = parseBlocksFromHtml(html);
  if (!blocks.length) return;
  // apply indent by wrapping paragraphs/lists - simple approach: temporarily adjust margin
  if (opts?.indent) {
    const oldX = writer.marginX;
    const oldW = writer.contentWidth;
    writer.marginX = oldX + opts.indent;
    writer.contentWidth = oldW - opts.indent;
    renderBlocks(writer, blocks, baseSize, 0);
    writer.marginX = oldX;
    writer.contentWidth = oldW;
  } else {
    renderBlocks(writer, blocks, baseSize, 0);
  }
}

function drawSectionTitle(writer: PdfWriter, title: string, size: number) {
  writer.ensureSpace(14);
  writer.setFont('bold', size, 0);
  const y = writer.y;
  writer.pdf.text(title.toUpperCase(), writer.marginX, y);
  writer.y += 1.8;
  writer.pdf.setDrawColor(60); writer.pdf.setLineWidth(0.25);
  writer.pdf.line(writer.marginX, writer.y, writer.pageWidth - writer.marginX, writer.y);
  writer.y += 5;
}

function renderSection(writer: PdfWriter, title: string, content: string | null | undefined, baseSize: number, sectionTitleSize: number, hideEmpty: boolean, sectionGap: number) {
  if (hideEmpty && isRichTextEmpty(content)) return;
  drawSectionTitle(writer, title, sectionTitleSize);
  if (!isRichTextEmpty(content)) {
    renderRichContent(writer, content, baseSize);
  } else {
    writer.writeParagraph([{ text: 'No entry provided.', italic: true }], { size: Math.max(9, baseSize - 1), color: 110, indent: 2, align: 'left', spaceAfter: 2 });
  }
  writer.y += sectionGap;
}


export async function exportCaseDigestToPDF(
  digest: CaseDigestPdfData,
  fileName: string,
  paperSize: 'A4' | 'Letter' | 'Legal' = 'A4',
  profile?: DigestPdfProfile | null
): Promise<void> {
  const writer = new PdfWriter(paperSize);
  await writer.initFonts();
  const layout = getAutoTextLayout(digest, profile);
  const bodyFontSize = layout.bodyFontSize;
  const lineHeight = layout.lineHeight;
  const hideEmpty = !!profile?.hide_empty_sections;

  const title = (digest.case_title || 'Untitled Case').trim();
  const docTitle = title || 'Case Digest';
  writer.pdf.setProperties({ title: docTitle, subject: 'Case Digest', author: 'LexStudious PH', creator: 'LexStudious PH' });

  // Masthead
  writer.setFont('normal', 8.5, 70);
  writer.pdf.text('CASE DIGEST  |  PHILIPPINE JURISPRUDENCE', writer.pageWidth / 2, writer.y, { align: 'center' });
  writer.y += 3;
  writer.pdf.setDrawColor(0); writer.pdf.setLineWidth(0.3);
  writer.pdf.line(writer.marginX, writer.y, writer.pageWidth - writer.marginX, writer.y);
  writer.y += 8;
  writer.setFont('bold', layout.titleFontSize, 0);
  const titleLines = writer.pdf.splitTextToSize(title.toUpperCase(), writer.contentWidth - 10);
  const titleLineH = layout.titleFontSize * 0.42;
  for (const tl of titleLines) { writer.pdf.text(tl, writer.pageWidth / 2, writer.y, { align: 'center' }); writer.y += titleLineH; }
  writer.y += 2;
  writer.setFont('normal', layout.metaFontSize, 30);
  if (digest.gr_number?.trim()) { writer.pdf.text(String(digest.gr_number).trim(), writer.pageWidth / 2, writer.y, { align: 'center' }); writer.y += 4.5; }
  const metaParts = [
    digest.decision_date ? `Promulgated: ${formatDate(digest.decision_date)}` : '',
    digest.ponente ? `Ponente: ${String(digest.ponente).trim()}` : '',
  ].filter(Boolean);
  if (metaParts.length) { writer.pdf.text(metaParts.join('   |   '), writer.pageWidth / 2, writer.y, { align: 'center' }); writer.y += 4.5; }
  writer.y += 2;
  writer.pdf.setDrawColor(0); writer.pdf.setLineWidth(0.6); writer.pdf.line(writer.marginX, writer.y, writer.pageWidth - writer.marginX, writer.y);
  writer.y += 1.5;
  writer.pdf.setLineWidth(0.2); writer.pdf.line(writer.marginX, writer.y, writer.pageWidth - writer.marginX, writer.y);
  writer.y += 6;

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
    const labelW = 42;
    const rowH = Math.max(4.8, layout.infoFontSize * 0.58);
    const boxH = infoRows.length * rowH + 4;
    writer.ensureSpace(boxH + 4);
    writer.pdf.setDrawColor(180); writer.pdf.setFillColor(250, 250, 250);
    writer.pdf.rect(writer.marginX, writer.y - 3, writer.contentWidth, boxH, 'FD');
    for (const [label, value] of infoRows) {
      writer.setFont('bold', layout.infoFontSize, 30);
      writer.pdf.text(`${label}:`, writer.marginX + 2, writer.y);
      writer.setFont('normal', layout.infoFontSize, 0);
      const valLines = writer.pdf.splitTextToSize(value, writer.contentWidth - labelW - 6);
      writer.pdf.text(valLines[0] || '', writer.marginX + labelW, writer.y);
      writer.y += rowH;
      for (let vi = 1; vi < valLines.length; vi++) { writer.ensureSpace(rowH); writer.pdf.text(valLines[vi], writer.marginX + labelW, writer.y); writer.y += rowH - 0.5; }
    }
    writer.y += 2;
  }
  if (digest.source_url?.trim()) {
    writer.writeParagraph([{ text: `Source: ${String(digest.source_url).trim()}`, italic: true }], { size: 8.5, color: 70, align: 'left', spaceAfter: 1 });
  }

  const isLawStudent = digest.template_type === 'law_student';
  const issues = digest.issues || [];
  const authorities = digest.authorities || [];

  const renderIssues = (titleLabel: string) => {
    if (hideEmpty && issues.length === 0) return;
    drawSectionTitle(writer, titleLabel, layout.sectionTitleSize);
    if (!issues.length) {
      writer.writeParagraph([{ text: '[No legal issues specified]', italic: true }], { size: 9, color: 130, indent: 2, align: 'left' });
      writer.y += 2; return;
    }
    issues.forEach((iss, idx) => {
      const issueBlocks = parseBlocksFromHtml(iss.issue_text);
      // prefix "n. " to first block text
      if (issueBlocks.length) {
        const first = issueBlocks[0];
        if (first.type === 'paragraph' || first.type === 'heading') {
          first.runs = [{ text: `${idx + 1}. `, bold: true }, ...first.runs];
          renderBlocks(writer, [first], bodyFontSize, 0);
          if (issueBlocks.length > 1) renderRichContent(writer, null, bodyFontSize); // noop
          for (let k = 1; k < issueBlocks.length; k++) renderBlocks(writer, [issueBlocks[k]], bodyFontSize, 0);
        } else {
          writer.writeParagraph([{ text: `${idx + 1}. `, bold: true }, ...((first as any).runs || [])], { size: bodyFontSize, indent: 2, align: 'justify', spaceAfter: 1 });
        }
      } else {
        writer.writeParagraph([{ text: `${idx + 1}. [No issue text]` }], { size: bodyFontSize, indent: 2, align: 'justify', spaceAfter: 1 });
      }
      writer.y += 0.5;
    });
    writer.y += layout.sectionGap;
  };

  const renderRulings = (titleLabel: string) => {
    if (hideEmpty && !issues.some(i => !isRichTextEmpty(i.ruling_text))) return;
    drawSectionTitle(writer, titleLabel, layout.sectionTitleSize);
    if (!issues.length) {
      writer.writeParagraph([{ text: '[No ruling specified]', italic: true }], { size: 9, color: 130, indent: 2, align: 'left' });
      writer.y += 2; return;
    }
    issues.forEach((iss, idx) => {
      writer.writeParagraph([{ text: `${idx + 1}.`, bold: true }], { size: bodyFontSize, indent: 0, spaceAfter: 0.2, align: 'left' });
      if (!isRichTextEmpty(iss.ruling_text)) renderRichContent(writer, iss.ruling_text, bodyFontSize, { indent: 5 });
      else writer.writeParagraph([{ text: '[No ruling text]', italic: true }], { size: bodyFontSize - 0.5, color: 120, indent: 5, align: 'left' });
      writer.y += 1;
    });
    writer.y += layout.sectionGap;
  };

  if (isLawStudent) {
    const titleCitation = [
      digest.case_title ? `Complete Case Title: ${digest.case_title}` : '',
      digest.gr_number ? `G.R. No.: ${digest.gr_number}` : '',
      digest.decision_date ? `Date of Promulgation: ${formatDate(digest.decision_date)}` : '',
      digest.ponente ? `Ponente: ${digest.ponente}` : '',
    ].filter(Boolean).join('\n');
    renderSection(writer, 'I. Title and Citation', `<p>${titleCitation.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br/>')}</p>`, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    renderSection(writer, 'II. Facts of the Case', digest.facts, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    renderSection(writer, 'III. Procedural History', digest.procedural_history, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    renderSection(writer, 'IV. Arguments / Contentions of the Parties', digest.arguments_contentions, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    renderIssues('V. Issues');
    renderRulings('VI. Ruling');
    renderSection(writer, 'VII. Ratio Decidendi / Legal Doctrines', digest.ratio_decidendi, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    if (!hideEmpty || !isRichTextEmpty(digest.disposition)) renderSection(writer, 'Disposition / Fallo', digest.disposition, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
  } else {
    renderSection(writer, 'I. Statement of Facts', digest.facts, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    if (!hideEmpty || !isRichTextEmpty(digest.procedural_history)) renderSection(writer, 'II. Procedural History', digest.procedural_history, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    const hasPH = !isRichTextEmpty(digest.procedural_history);
    const issueTitle = hasPH ? 'III. Issues & Ruling' : 'II. Issues & Ruling';
    if (!hideEmpty || issues.length > 0) {
      drawSectionTitle(writer, issueTitle, layout.sectionTitleSize);
      if (!issues.length) {
        writer.writeParagraph([{ text: '[No legal issues specified]', italic: true }], { size: 9, color: 130, indent: 2, align: 'left' });
      } else {
        issues.forEach((iss, idx) => {
          writer.ensureSpace(10);
          const issueRuns = cleanRuns(parseInline(new DOMParser().parseFromString(`<div>${iss.issue_text || ''}</div>`, 'text/html').body, {}));
          writer.writeParagraph([{ text: `ISSUE ${idx + 1}: `, bold: true }, ...(issueRuns.length ? issueRuns : [{ text: '[No issue text]', italic: true }])], { size: 9.5, align: 'justify', indent: 2, spaceAfter: 0.8 });
          writer.writeParagraph([{ text: 'RULING:', bold: true }], { size: 8.5, align: 'left', indent: 6, spaceAfter: 0.2, color: 60 });
          if (!isRichTextEmpty(iss.ruling_text)) renderRichContent(writer, iss.ruling_text, bodyFontSize, { indent: 6 });
          else writer.writeParagraph([{ text: '[No ruling text]', italic: true }], { size: 9, color: 120, indent: 6, align: 'left' });
          writer.y += 1.5;
        });
      }
      writer.y += layout.sectionGap;
    }
    if (!hideEmpty || !isRichTextEmpty(digest.ratio_decidendi)) renderSection(writer, 'Ratio Decidendi (Legal Reasoning)', digest.ratio_decidendi, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    if (!hideEmpty || !isRichTextEmpty(digest.doctrine)) renderSection(writer, 'Legal Doctrine / Syllabi', digest.doctrine, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    if (!hideEmpty || !isRichTextEmpty(digest.application_analysis)) renderSection(writer, 'Application & Legal Analysis', digest.application_analysis, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
    if (!hideEmpty || !isRichTextEmpty(digest.disposition)) renderSection(writer, 'Final Court Disposition', digest.disposition, bodyFontSize, layout.sectionTitleSize, hideEmpty, layout.sectionGap);
  }

  // Authorities
  if (!hideEmpty || authorities.length > 0) {
    drawSectionTitle(writer, 'LEGAL BASIS / AUTHORITIES CITED', layout.sectionTitleSize);
    if (authorities.length) {
      authorities.forEach((a, i) => {
        writer.ensureSpace(8);
        const head = [a.authority_title || 'Untitled authority', a.citation ? `- ${a.citation}` : '', a.authority_type ? `(${a.authority_type})` : ''].filter(Boolean).join(' ');
        writer.writeParagraph([{ text: `${i + 1}. ${head}` }], { size: 9.5, indent: 2, align: 'left', spaceAfter: 0.4 });
        if (!isRichTextEmpty(a.relevant_provision)) renderRichContent(writer, a.relevant_provision, 9.2, { indent: 7 });
        if (a.notes?.trim()) writer.writeParagraph([{ text: `Note: ${String(a.notes).trim()}`, italic: true }], { size: 9, indent: 7, color: 70, spaceAfter: 0.5, align: 'left' });
        writer.y += 0.8;
      });
    } else {
      writer.writeParagraph([{ text: 'No entry provided.', italic: true }], { size: 9.5, color: 110, indent: 2, align: 'left' });
    }
    writer.y += 2;
  }

  // Personal notes
  if (profile?.include_personal_notes !== false && !isRichTextEmpty(digest.personal_notes)) {
    writer.ensureSpace(18);
    const noteBlocks = parseBlocksFromHtml(digest.personal_notes);
    // compute approximate box height
    // simple approach: render into a temp measurement by simulating? Easier: draw title then content inside a light box by drawing box after measuring y delta.
    const startY = writer.y - 3;
    const startPage = writer.pdf.getNumberOfPages();
    const boxX = writer.marginX;
    const boxW = writer.contentWidth;
    // Draw box background for first page region (simplified: draw border around content area used)
    writer.setFont('bold', 9, 30);
    writer.pdf.text('PERSONAL NOTES / EXAM REMINDERS', writer.marginX + 3, writer.y + 1.5);
    writer.y += 6.5;
    writer.setFont('normal', 9, 0);
    const beforeY = writer.y;
    renderBlocks(writer, noteBlocks, 9, 0);
    const endY = writer.y;
    // draw a rect on the pages used (best-effort: if same page)
    if (writer.pdf.getNumberOfPages() === startPage) {
      writer.pdf.setDrawColor(190); writer.pdf.setFillColor(252, 252, 250);
      // redraw border behind not possible; draw outline
      writer.pdf.setDrawColor(190);
      writer.pdf.rect(boxX, startY, boxW, (endY - startY) + 3);
    }
    writer.y += 2;
  }

  // End mark
  writer.ensureSpace(12);
  writer.pdf.setDrawColor(120); writer.pdf.setLineWidth(0.2);
  writer.pdf.line(writer.marginX, writer.y, writer.pageWidth - writer.marginX, writer.y); writer.y += 4;
  writer.setFont('normal', 8, 90);
  writer.pdf.text('Prepared using LexStudious PH', writer.marginX, writer.y);
  writer.pdf.text(`Date generated: ${new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'})}`, writer.pageWidth - writer.marginX, writer.y, { align: 'right' });

  const total = writer.pdf.getNumberOfPages();
  for (let i = 1; i <= total; i++) { writer.pdf.setPage(i); drawHeaderFooter(writer, { title: docTitle, grNumber: digest.gr_number || null, footerLabel: 'LexStudious PH  |  Case Digest' }, i, total); }
  writer.pdf.save(fileName);
}
