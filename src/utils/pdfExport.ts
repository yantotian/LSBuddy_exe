import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

const PAGE_FORMATS: Record<'A4' | 'Letter' | 'Legal', [number, number]> = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
};

const PAGE_MARGIN_X_MM = 25.4; // 1 in
const PAGE_MARGIN_Y_MM = 25.4; // 1 in
const BREAK_SEARCH_MM = 24;
const PRINT_DPI = 96;
const HEADER_FONT_SIZE = 8;
const FOOTER_FONT_SIZE = 8;
const MIN_PAGE_FILL_RATIO = 0.1;
const KEEP_WITH_NEXT_MM = 25;
const MAX_AVOID_BLOCK_RATIO = 0.25;

interface PdfMeta {
  title?: string;
  grNumber?: string | null;
  subject?: string;
  author?: string;
  footerLabel?: string;
  notFoundMessage?: string;
  emptyMessage?: string;
}

interface AvoidZone {
  top: number;
  bottom: number;
}

interface PageBreakData {
  avoidZones: AvoidZone[];
  blockBottoms: number[];
}

function createPrintableClone(element: HTMLElement, widthPx: number) {
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-10000px';
  container.style.top = '0';
  container.style.width = `${widthPx}px`;
  container.style.background = '#ffffff';
  container.style.zIndex = '-1';
  container.style.pointerEvents = 'none';

  const clone = element.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.querySelectorAll('[data-pdf-footer]').forEach((node) => node.remove());
  clone.style.width = `${widthPx}px`;
  clone.style.maxWidth = 'none';
  clone.style.margin = '0';
  clone.style.padding = '0';
  clone.style.boxSizing = 'border-box';
  clone.style.border = 'none';
  clone.style.borderRadius = '0';
  clone.style.boxShadow = 'none';
  clone.style.background = '#ffffff';
  clone.style.overflow = 'visible';

  container.appendChild(clone);
  document.body.appendChild(container);

  return {
    clone,
    cleanup: () => container.remove(),
  };
}

/**
 * Finds a mostly-white row above the preferred page break so that text lines
 * are not sliced in half between PDF pages. When no fully blank row exists,
 * the row with the least ink is used instead.
 */
function findSafePageBreak(
  canvas: HTMLCanvasElement,
  preferredY: number,
  searchStartY: number
): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return preferredY;

  const startY = Math.max(0, Math.floor(searchStartY));
  const endY = Math.min(canvas.height, Math.floor(preferredY));
  const height = endY - startY;
  if (height <= 0) return preferredY;

  const { data } = ctx.getImageData(0, startY, canvas.width, height);
  const stride = canvas.width * 4;
  let bestRow = height - 1;
  let bestInk = Number.POSITIVE_INFINITY;

  for (let row = height - 1; row >= 0; row--) {
    const rowStart = row * stride;
    let ink = 0;
    for (let x = 0; x < canvas.width; x++) {
      const i = rowStart + x * 4;
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) {
        ink++;
        if (ink >= bestInk) break;
      }
    }
    if (ink === 0) return startY + row;
    if (ink < bestInk) {
      bestInk = ink;
      bestRow = row;
    }
  }

  return startY + bestRow;
}

function collectPageBreakData(
  clone: HTMLElement,
  canvas: HTMLCanvasElement,
  pageContentHeightPx: number,
  pxPerMm: number
): PageBreakData {
  const cloneRect = clone.getBoundingClientRect();
  if (cloneRect.height <= 0) return { avoidZones: [], blockBottoms: [] };

  const scaleY = canvas.height / cloneRect.height;
  const toCanvasY = (y: number) => (y - cloneRect.top) * scaleY;
  const keepWithNextPx = KEEP_WITH_NEXT_MM * pxPerMm;
  const avoidZones: AvoidZone[] = [];
  const blockBottoms = new Set<number>();

  clone.querySelectorAll('h1, h2, h3, h4, [data-pdf-keep-with-next]').forEach((heading) => {
    const rect = heading.getBoundingClientRect();
    const top = toCanvasY(rect.top);
    const bottom = toCanvasY(rect.bottom);
    let zoneBottom = bottom + keepWithNextPx;
    const next = heading.nextElementSibling as HTMLElement | null;
    if (next) {
      zoneBottom = Math.min(zoneBottom, toCanvasY(next.getBoundingClientRect().bottom));
    }
    if (zoneBottom > top) {
      avoidZones.push({ top, bottom: zoneBottom });
      blockBottoms.add(Math.max(0, top - 1));
    }
  });

  clone.querySelectorAll<HTMLElement>('[data-pdf-avoid-break]').forEach((el) => {
    const rect = el.getBoundingClientRect();
    const top = toCanvasY(rect.top);
    const bottom = toCanvasY(rect.bottom);
    if (bottom > top && bottom - top <= pageContentHeightPx * MAX_AVOID_BLOCK_RATIO) {
      avoidZones.push({ top, bottom });
      blockBottoms.add(Math.max(0, top - 1));
    }
  });

  clone.querySelectorAll('p, li, ul, ol, blockquote, table').forEach((el) => {
    const bottom = toCanvasY(el.getBoundingClientRect().bottom);
    if (bottom > 0) blockBottoms.add(bottom);
  });

  Array.from(clone.children).forEach((child) => {
    const bottom = toCanvasY(child.getBoundingClientRect().bottom);
    if (bottom > 0) blockBottoms.add(bottom);
  });

  avoidZones.sort((a, b) => a.top - b.top);
  const merged: AvoidZone[] = [];
  for (const zone of avoidZones) {
    const last = merged[merged.length - 1];
    if (last && zone.top <= last.bottom) {
      last.bottom = Math.max(last.bottom, zone.bottom);
    } else {
      merged.push({ ...zone });
    }
  }

  return {
    avoidZones: merged,
    blockBottoms: Array.from(blockBottoms)
      .filter((y) => y > 0 && y < canvas.height)
      .sort((a, b) => a - b),
  };
}

function findPageBreak(
  canvas: HTMLCanvasElement,
  sourceY: number,
  preferredBottom: number,
  pageContentHeightPx: number,
  breakSearchPx: number,
  breakData: PageBreakData
): number {
  const absoluteMinBottom = sourceY + pageContentHeightPx * MIN_PAGE_FILL_RATIO;
  let candidate = findSafePageBreak(canvas, preferredBottom, preferredBottom - breakSearchPx);

  if (candidate <= sourceY) candidate = preferredBottom;

  const zone = breakData.avoidZones.find(
    (item) => candidate > item.top && candidate < item.bottom
  );
  if (zone) {
    candidate = zone.top > sourceY + 1 ? zone.top : preferredBottom;
  }

  if (candidate - sourceY < pageContentHeightPx * MIN_PAGE_FILL_RATIO) {
    const fallback = breakData.blockBottoms
      .filter((bottom) => bottom >= absoluteMinBottom && bottom <= preferredBottom)
      .filter(
        (bottom) =>
          !breakData.avoidZones.some((item) => bottom > item.top && bottom < item.bottom)
      )
      .pop();
    candidate = fallback ?? preferredBottom;
  }

  return Math.min(Math.max(candidate, sourceY + 1), preferredBottom);
}

function isBlankRegion(canvas: HTMLCanvasElement, y: number, height: number): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;

  const { data } = ctx.getImageData(0, y, canvas.width, height);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250) return false;
  }
  return true;
}

function truncateText(pdf: jsPDF, text: string, maxWidth: number): string {
  const safeText = pdfSafeText(text);
  if (!safeText) return '';
  if (pdf.getTextWidth(safeText) <= maxWidth) return safeText;

  let truncated = safeText;
  while (truncated.length > 0 && pdf.getTextWidth(`${truncated}...`) > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated ? `${truncated}...` : '';
}

export function sanitizeFileName(caseTitle: string, grNumber?: string | null, suffix = ''): string {
  const cleanTitle = (caseTitle || 'Document')
    .trim()
    .replace(/[^a-zA-Z0-9_\s-]/g, '')
    .replace(/\s+/g, '_');

  const cleanGR = grNumber
    ? grNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '_').replace(/__+/g, '_')
    : '';

  const parts = [cleanTitle];
  if (cleanGR) parts.push(cleanGR);
  if (suffix) parts.push(suffix.trim().replace(/[^a-zA-Z0-9_\s-]/g, '').replace(/\s+/g, '_'));

  return `${parts.join('_') || 'Document'}.pdf`;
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

  const [pageWidth, pageHeight] = PAGE_FORMATS[paperSize] || PAGE_FORMATS.A4;
  const contentWidth = pageWidth - PAGE_MARGIN_X_MM * 2;
  const contentHeight = pageHeight - PAGE_MARGIN_Y_MM * 2;
  const captureWidthPx = Math.round((contentWidth / 25.4) * PRINT_DPI);

  const { clone, cleanup } = createPrintableClone(element, captureWidthPx);
  await document.fonts.ready;

  const capture = await (async () => {
    try {
      const canvas = await html2canvas(clone, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        windowWidth: Math.max(window.innerWidth, captureWidthPx + 64),
      });
      const mmPerPx = contentWidth / canvas.width;
      const pageContentHeightPx = contentHeight / mmPerPx;
      const breakSearchPx = BREAK_SEARCH_MM / mmPerPx;
      const breakData = collectPageBreakData(
        clone,
        canvas,
        pageContentHeightPx,
        1 / mmPerPx
      );
      return { canvas, mmPerPx, pageContentHeightPx, breakSearchPx, breakData };
    } finally {
      cleanup();
    }
  })();

  const { canvas, mmPerPx, pageContentHeightPx, breakSearchPx, breakData } = capture;

  const slices: Array<{ dataUrl: string; heightMm: number }> = [];
  let sourceY = 0;

  while (sourceY < canvas.height) {
    const remaining = canvas.height - sourceY;
    const preferredHeight = Math.min(remaining, pageContentHeightPx);
    let sliceHeight = preferredHeight;

    if (remaining > pageContentHeightPx) {
      const preferredBottom = sourceY + pageContentHeightPx;
      const safeBottom = findPageBreak(
        canvas,
        sourceY,
        preferredBottom,
        pageContentHeightPx,
        breakSearchPx,
        breakData
      );
      sliceHeight = Math.max(1, safeBottom - sourceY);
    }

    sliceHeight = Math.min(sliceHeight, remaining);
    const slicePx = Math.max(1, Math.floor(sliceHeight));

    if (sourceY > 0 && isBlankRegion(canvas, sourceY, slicePx)) {
      sourceY += slicePx;
      continue;
    }

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = canvas.width;
    pageCanvas.height = slicePx;
    const pageCtx = pageCanvas.getContext('2d');
    if (!pageCtx) {
      throw new Error('Could not prepare the PDF page canvas');
    }

    pageCtx.fillStyle = '#ffffff';
    pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    pageCtx.drawImage(
      canvas,
      0,
      sourceY,
      canvas.width,
      slicePx,
      0,
      0,
      canvas.width,
      slicePx
    );

    slices.push({
      dataUrl: pageCanvas.toDataURL('image/jpeg', 0.95),
      heightMm: Math.min(slicePx * mmPerPx, contentHeight),
    });

    sourceY += slicePx;
  }

  if (slices.length === 0) {
    throw new Error(meta.emptyMessage || 'The document is empty');
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, pageHeight],
    compress: true,
  });

  const documentTitle = pdfSafeText(meta.title?.trim() || 'Document');
  const grNumber = pdfSafeText(meta.grNumber?.trim() || '');
  const subject = pdfSafeText(meta.subject?.trim() || 'Document');
  const author = pdfSafeText(meta.author?.trim() || 'LexStudious PH');
  const footerLabel = pdfSafeText(meta.footerLabel?.trim() || 'LexStudious PH');
  const totalPages = slices.length;
  const headerTextY = PAGE_MARGIN_Y_MM - 9;
  const headerLineY = PAGE_MARGIN_Y_MM - 5;
  const footerLineY = pageHeight - PAGE_MARGIN_Y_MM + 5;
  const footerTextY = pageHeight - PAGE_MARGIN_Y_MM + 9;

  pdf.setProperties({
    title: documentTitle,
    subject,
    author,
    creator: author,
  });

  slices.forEach((slice, index) => {
    if (index > 0) pdf.addPage();

    pdf.addImage(
      slice.dataUrl,
      'JPEG',
      PAGE_MARGIN_X_MM,
      PAGE_MARGIN_Y_MM,
      contentWidth,
      slice.heightMm
    );

    if (index > 0) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(HEADER_FONT_SIZE);
      pdf.setTextColor(90);
      const headerTitle = truncateText(pdf, documentTitle, contentWidth - 55);
      if (headerTitle) {
        pdf.text(headerTitle, PAGE_MARGIN_X_MM, headerTextY);
      }
      if (grNumber) {
        pdf.text(grNumber, pageWidth - PAGE_MARGIN_X_MM, headerTextY, { align: 'right' });
      }
      pdf.setDrawColor(190);
      pdf.setLineWidth(0.2);
      pdf.line(PAGE_MARGIN_X_MM, headerLineY, pageWidth - PAGE_MARGIN_X_MM, headerLineY);
    }

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(FOOTER_FONT_SIZE);
    pdf.setTextColor(90);
    pdf.setDrawColor(190);
    pdf.setLineWidth(0.2);
    pdf.line(PAGE_MARGIN_X_MM, footerLineY, pageWidth - PAGE_MARGIN_X_MM, footerLineY);
    pdf.text(footerLabel, PAGE_MARGIN_X_MM, footerTextY);
    pdf.text(`Page ${index + 1} of ${totalPages}`, pageWidth - PAGE_MARGIN_X_MM, footerTextY, {
      align: 'right',
    });
  });

  pdf.save(fileName);
}

export function triggerBrowserPrint(elementId?: string): void {
  // When an element id is provided, print only that element (e.g. the
  // "Live Assembled Document") in an isolated window, mirroring PDF export.
  if (!elementId) {
    window.print();
    return;
  }
  const element = document.getElementById(elementId);
  if (!element) {
    window.print();
    return;
  }

  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) {
    // Popup blocked: fall back to whole-page print.
    window.print();
    return;
  }

  const styles = Array.from(
    document.querySelectorAll('link[rel="stylesheet"], style')
  )
    .map((node) => node.outerHTML)
    .join('\n');

  printWindow.document.write(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Print</title>${styles}</head><body>${element.outerHTML}</body></html>`
  );
  printWindow.document.close();
  printWindow.focus();

  const doPrint = () => {
    try {
      printWindow.print();
    } finally {
      // Give the browser a moment to spool before closing.
      setTimeout(() => printWindow.close(), 300);
    }
  };

  // Wait for stylesheets/fonts to load before printing.
  if (printWindow.document.readyState === 'complete') {
    setTimeout(doPrint, 300);
  } else {
    printWindow.onload = () => setTimeout(doPrint, 300);
  }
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

type PdfBlock =
  | { type: 'paragraph'; text: string; indent?: number; italic?: boolean; bold?: boolean; prefix?: string }
  | { type: 'bullet'; text: string; indent?: number }
  | { type: 'numbered'; text: string; indent?: number; index: number };

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  bull: '-',
  copy: '(c)',
  deg: 'deg',
  divide: '/',
  euro: 'EUR ',
  frac12: '1/2',
  frac14: '1/4',
  frac34: '3/4',
  gt: '>',
  hellip: '...',
  laquo: '<<',
  ldquo: '"',
  lsquo: "'",
  lt: '<',
  mdash: '-',
  middot: '-',
  nbsp: ' ',
  ndash: '-',
  para: 'Sec.',
  pound: 'GBP ',
  quot: '"',
  raquo: '>>',
  rdquo: '"',
  reg: '(r)',
  rsquo: "'",
  sect: 'Sec.',
  times: 'x',
  trade: '(tm)',
  yen: 'JPY ',
};

const PDF_TEXT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ''],
  [/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' '],
  [/\u00ad/g, ''],
  [/\u20b1/g, 'PHP '],
  [/\u20b9/g, 'INR '],
  [/\u20ac/g, 'EUR '],
  [/\u00a3/g, 'GBP '],
  [/\u00a5/g, 'JPY '],
  [/\u00d7/g, 'x'],
  [/\u00f7/g, '/'],
  [/\u00b1/g, '+/-'],
  [/\u2018|\u2019|\u02bc|\u02bd/g, "'"],
  [/\u201c|\u201d/g, '"'],
  [/\u2013|\u2014|\u2212/g, '-'],
  [/\u2026/g, '...'],
  [/\u2022|\u25cf|\u25aa|\u25a0/g, '-'],
];

function isPdfSafeCharacter(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff);
}

function normalizePdfText(value: string): string {
  let replaced = value;
  for (const [pattern, replacement] of PDF_TEXT_REPLACEMENTS) {
    replaced = replaced.replace(pattern, replacement);
  }

  let normalized = '';
  for (const char of Array.from(replaced)) {
    if (isPdfSafeCharacter(char)) {
      normalized += char;
      continue;
    }

    const decomposed = char
      .normalize('NFKD')
      .replace(/[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g, '');
    const safeDecomposed = Array.from(decomposed).filter(isPdfSafeCharacter).join('');
    normalized += safeDecomposed || '?';
  }

  return normalized.replace(/ {2,}/g, ' ');
}

function decodeNumericEntity(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  try {
    return normalizePdfText(String.fromCodePoint(code));
  } catch {
    return '';
  }
}

function decodeHtmlEntitiesFallback(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => decodeNumericEntity(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => decodeNumericEntity(Number.parseInt(decimal, 10)))
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name: string) => HTML_ENTITIES[name.toLowerCase()] ?? match);
}

function decodeHtmlEntities(text: string): string {
  const value = String(text ?? '');
  if (!value) return '';
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(value, 'text/html');
    return doc.documentElement.textContent ?? value;
  }
  return decodeHtmlEntitiesFallback(value);
}

function pdfSafeText(value?: string | null): string {
  return normalizePdfText(decodeHtmlEntities(String(value ?? '')));
}

function htmlToBlocks(html?: string | null): PdfBlock[] {
  if (!html || !String(html).trim()) return [];
  const raw = String(html).trim();
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    return raw.split(/\n+/).map((t) => t.trim()).filter(Boolean).map((text) => ({ type: 'paragraph', text }));
  }
  const normalized = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|blockquote|pre|li)>/gi, '</$1>\n');
  const blocks: PdfBlock[] = [];
  const lines = normalized
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  let olIndex = 0;
  for (const line of lines) {
    const isLi = /<li\b/i.test(line);
    const isOlContext = /data-list=["']ordered|ql-ordered/i.test(line);
    let text = line
      .replace(/<li[^>]*>/gi, '')
      .replace(/<\/li>/gi, '')
      .replace(/<[^>]+>/g, '')
      ;
    text = decodeHtmlEntities(text).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (isLi) {
      if (isOlContext) {
        olIndex += 1;
        blocks.push({ type: 'numbered', text, index: olIndex });
      } else {
        olIndex = 0;
        blocks.push({ type: 'bullet', text });
      }
    } else {
      olIndex = 0;
      blocks.push({ type: 'paragraph', text });
    }
  }
  return blocks.length ? blocks : [];
}

function hasRichContent(val?: string | null): boolean {
  if (!val) return false;
  const t = decodeHtmlEntities(String(val).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim();
  return t.length > 0;
}

function formatDate(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

function stripHtml(value?: string | null): string {
  return decodeHtmlEntities(String(value ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function estimateDigestTextLength(digest: CaseDigestPdfData): number {
  const parts: string[] = [
    digest.case_title,
    digest.gr_number,
    digest.petitioner,
    digest.respondent,
    digest.ponente,
    digest.facts,
    digest.procedural_history,
    digest.arguments_contentions,
    digest.ratio_decidendi,
    digest.doctrine,
    digest.application_analysis,
    digest.disposition,
    digest.personal_notes,
  ].map((v) => stripHtml(v));

  for (const issue of digest.issues || []) {
    parts.push(stripHtml(issue.issue_text));
    parts.push(stripHtml(issue.ruling_text));
  }
  for (const auth of digest.authorities || []) {
    parts.push(stripHtml(auth.authority_title));
    parts.push(stripHtml(auth.citation));
    parts.push(stripHtml(auth.relevant_provision));
    parts.push(stripHtml(auth.notes));
  }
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

  if (density > 24000) {
    bodyFontSize = hasExplicitSize ? Math.max(9.5, baseSize - 0.75) : 9.75;
    lineHeight = 1.32;
    sectionGap = 1.8;
    metaFontSize = 8.75;
    infoFontSize = 8.5;
    sectionTitleSize = 10;
  } else if (density > 15000) {
    bodyFontSize = hasExplicitSize ? Math.max(10, baseSize - 0.5) : 10.25;
    lineHeight = 1.38;
    sectionGap = 2.1;
    metaFontSize = 9;
    infoFontSize = 8.75;
    sectionTitleSize = 10.25;
  } else if (density < 2500) {
    bodyFontSize = hasExplicitSize ? Math.min(12.5, baseSize + 0.5) : 11.5;
    lineHeight = 1.55;
    sectionGap = 3;
    metaFontSize = 10;
    infoFontSize = 9.25;
    sectionTitleSize = 11;
  }

  const titleLen = (digest.case_title || '').trim().length;
  if (titleLen > 140) titleFontSize = 12.5;
  else if (titleLen > 100) titleFontSize = 13.5;
  else if (titleLen > 70) titleFontSize = 14.5;
  else if (titleLen > 45) titleFontSize = 15.5;

  if (bodyFontSize <= 10 && titleFontSize > 14) titleFontSize -= 0.5;
  if (density > 18000) metaFontSize = Math.min(metaFontSize, 9);

  return { bodyFontSize, lineHeight, titleFontSize, sectionGap, metaFontSize, infoFontSize, sectionTitleSize, totalChars: density };
}

export async function exportCaseDigestToPDF(
  digest: CaseDigestPdfData,
  fileName: string,
  paperSize: 'A4' | 'Letter' | 'Legal' = 'A4',
  profile?: DigestPdfProfile | null
): Promise<void> {
  const [pageWidth, pageHeight] = PAGE_FORMATS[paperSize] || PAGE_FORMATS.A4;
  const marginX = PAGE_MARGIN_X_MM;
  const marginTop = PAGE_MARGIN_Y_MM + 8;
  const marginBottom = PAGE_MARGIN_Y_MM + 10;
  const contentWidth = pageWidth - marginX * 2;
  const layout = getAutoTextLayout(digest, profile);
  const lineHeight = layout.lineHeight;
  const bodyFontSize = layout.bodyFontSize;
  const font = (profile?.preferred_font || '').toLowerCase().includes('arial') ? 'helvetica'
    : (profile?.preferred_font || '').toLowerCase().includes('times') ? 'times'
    : (profile?.preferred_font || '').toLowerCase().includes('garamond') ? 'times'
    : (profile?.preferred_font || '').toLowerCase().includes('georgia') ? 'times'
    : 'times';

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [pageWidth, pageHeight], compress: true });
  pdf.setProperties({
    title: pdfSafeText(digest.case_title || 'Case Digest'),
    subject: 'Case Digest',
    author: 'LexStudious PH',
    creator: 'LexStudious PH',
  });

  let y = marginTop;

  const drawHeaderFooter = (pageNumber: number, total: number) => {
    pdf.setFont(font, 'normal');
    pdf.setFontSize(HEADER_FONT_SIZE);
    pdf.setTextColor(90);
    if (pageNumber > 1) {
      const title = truncateText(pdf, (digest.case_title?.trim() || 'Case Digest').toUpperCase(), contentWidth - 55);
      if (title) pdf.text(title, marginX, PAGE_MARGIN_Y_MM - 9);
      const grNumber = pdfSafeText(digest.gr_number?.trim() || '');
      if (grNumber) pdf.text(grNumber, pageWidth - marginX, PAGE_MARGIN_Y_MM - 9, { align: 'right' });
      pdf.setDrawColor(170); pdf.setLineWidth(0.2); pdf.line(marginX, PAGE_MARGIN_Y_MM - 5, pageWidth - marginX, PAGE_MARGIN_Y_MM - 5);
    }
    pdf.setDrawColor(170); pdf.setLineWidth(0.2); pdf.line(marginX, pageHeight - PAGE_MARGIN_Y_MM + 5, pageWidth - marginX, pageHeight - PAGE_MARGIN_Y_MM + 5);
    pdf.setFontSize(FOOTER_FONT_SIZE);
    pdf.setTextColor(90);
    pdf.text('LexStudious PH  |  Case Digest', marginX, pageHeight - PAGE_MARGIN_Y_MM + 9);
    pdf.text(`Page ${pageNumber} of ${total}`, pageWidth - marginX, pageHeight - PAGE_MARGIN_Y_MM + 9, { align: 'right' });
    pdf.setTextColor(0);
  };

  const ensureSpace = (needed: number) => {
    if (y + needed <= pageHeight - marginBottom) return;
    pdf.addPage();
    y = marginTop;
  };

  const writeLines = (text: string, opts?: { size?: number; bold?: boolean; italic?: boolean; indent?: number; align?: 'left' | 'center' | 'justify' | 'right'; color?: number; extraGap?: number; lineHeightMult?: number; }) => {
    const size = opts?.size ?? bodyFontSize;
    const indent = opts?.indent ?? 0;
    const maxWidth = contentWidth - indent;
    pdf.setFont(font, opts?.bold && opts?.italic ? 'bolditalic' : opts?.bold ? 'bold' : opts?.italic ? 'italic' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(opts?.color ?? 0);
    const lh = (size * 0.3528) * (opts?.lineHeightMult ?? lineHeight);
    const paragraphs = pdfSafeText(text).split(/\n/);
    for (const para of paragraphs) {
      const words = para.trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) { y += lh * 0.6; continue; }
      const lines: string[] = [];
      let line = '';
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (pdf.getTextWidth(test) > maxWidth && line) { lines.push(line); line = w; }
        else line = test;
      }
      if (line) lines.push(line);
      for (let i = 0; i < lines.length; i++) {
        ensureSpace(lh + 1);
        const l = lines[i];
        if (opts?.align === 'center') pdf.text(l, pageWidth / 2, y, { align: 'center' });
        else if (opts?.align === 'right') pdf.text(l, pageWidth - marginX, y, { align: 'right' });
        else if (opts?.align === 'justify' && i < lines.length - 1 && l.includes(' ')) {
          // simple justify
          const wordsIn = l.split(' ');
          const gaps = wordsIn.length - 1;
          const base = wordsIn.join(' ');
          const extra = (maxWidth - pdf.getTextWidth(base)) / Math.max(gaps, 1);
          let x = marginX + indent;
          for (let wi = 0; wi < wordsIn.length; wi++) {
            pdf.text(wordsIn[wi], x, y);
            if (wi < gaps) x += pdf.getTextWidth(wordsIn[wi] + ' ') + extra;
          }
        } else {
          pdf.text(l, marginX + indent, y);
        }
        y += lh;
      }
      y += (opts?.extraGap ?? 0);
    }
  };


  const section = (title: string, content?: string | null) => {
    const hide = !!profile?.hide_empty_sections;
    if (hide && !hasRichContent(content)) return;
    ensureSpace(16);
    pdf.setFont(font, 'bold'); pdf.setFontSize(layout.sectionTitleSize); pdf.setTextColor(0);
    pdf.text(pdfSafeText(title).toUpperCase(), marginX, y);
    y += 1.8;
    pdf.setDrawColor(60); pdf.setLineWidth(0.25); pdf.line(marginX, y, pageWidth - marginX, y);
    y += 5;
    if (!hasRichContent(content)) {
      writeLines('No entry provided.', { size: 9.5, italic: true, color: 110, indent: 2 });
      y += 2;
      return;
    }
    for (const b of htmlToBlocks(content)) {
      if (b.type === 'bullet') writeLines(`- ${b.text}`, { indent: 5, align: 'justify', extraGap: 0.8 });
      else if (b.type === 'numbered') writeLines(`${b.index}. ${b.text}`, { indent: 5, align: 'justify', extraGap: 0.8 });
      else writeLines(b.text, { align: 'justify', extraGap: 1.4 });
    }
    y += layout.sectionGap;
  };

  // Masthead
  pdf.setFont(font, 'normal'); pdf.setFontSize(8.5); pdf.setTextColor(70);
  pdf.text(pdfSafeText('CASE DIGEST  |  PHILIPPINE JURISPRUDENCE'), pageWidth / 2, y, { align: 'center' });
  y += 3;
  pdf.setDrawColor(0); pdf.setLineWidth(0.3); pdf.line(marginX, y, pageWidth - marginX, y);
  y += 8;
  pdf.setFont(font, 'bold'); pdf.setFontSize(layout.titleFontSize); pdf.setTextColor(0);
  const titleLines = pdf.splitTextToSize(pdfSafeText((digest.case_title || 'Untitled Case').trim().toUpperCase()), contentWidth - 10);
  const titleLineH = layout.titleFontSize * 0.42;
  for (const tl of titleLines) { pdf.text(tl, pageWidth / 2, y, { align: 'center' }); y += titleLineH; }
  y += 2;
  pdf.setFont(font, 'normal'); pdf.setFontSize(layout.metaFontSize); pdf.setTextColor(30);
  const grLine = digest.gr_number?.trim() ? pdfSafeText(digest.gr_number.trim()) : '';
  if (grLine) { pdf.text(grLine, pageWidth / 2, y, { align: 'center' }); y += 4.5; }
  const metaParts = [
    digest.decision_date ? `Promulgated: ${formatDate(digest.decision_date)}` : '',
    digest.ponente ? `Ponente: ${digest.ponente.trim()}` : '',
  ].filter(Boolean);
  if (metaParts.length) { pdf.text(pdfSafeText(metaParts.join('   |   ')), pageWidth / 2, y, { align: 'center' }); y += 4.5; }
  y += 2;
  pdf.setDrawColor(0); pdf.setLineWidth(0.6); pdf.line(marginX, y, pageWidth - marginX, y);
  y += 1.5;
  pdf.setLineWidth(0.2); pdf.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  // Case information block
  const infoRows: Array<[string, string]> = [];
  if (digest.petitioner?.trim()) infoRows.push(['Petitioner / Plaintiff', digest.petitioner.trim()]);
  if (digest.respondent?.trim()) infoRows.push(['Respondent / Defendant', digest.respondent.trim()]);
  if (digest.area_of_law?.trim() || digest.related_subject?.trim()) {
    const subj = [digest.area_of_law?.trim() || 'General Law', digest.related_subject?.trim() ? `(${digest.related_subject.trim()})` : ''].filter(Boolean).join(' ');
    infoRows.push(['Subject / Area of Law', subj]);
  }
  if (digest.decision_date?.trim()) infoRows.push(['Date of Promulgation', formatDate(digest.decision_date)]);
  if (digest.ponente?.trim()) infoRows.push(['Ponente', digest.ponente.trim()]);
  if (infoRows.length) {
    const labelW = 42;
    const rowH = Math.max(4.8, layout.infoFontSize * 0.58);
    const boxH = infoRows.length * rowH + 4;
    ensureSpace(boxH + 4);
    pdf.setDrawColor(180); pdf.setFillColor(250, 250, 250);
    pdf.rect(marginX, y - 3, contentWidth, boxH, 'FD');
    for (const [label, value] of infoRows) {
      pdf.setFont(font, 'bold'); pdf.setFontSize(layout.infoFontSize); pdf.setTextColor(30);
      pdf.text(pdfSafeText(label + ':'), marginX + 2, y);
      pdf.setFont(font, 'normal'); pdf.setFontSize(layout.infoFontSize); pdf.setTextColor(0);
      const valLines = pdf.splitTextToSize(pdfSafeText(value), contentWidth - labelW - 6);
      pdf.text(valLines[0] || '', marginX + labelW, y);
      y += rowH;
      for (let vi = 1; vi < valLines.length; vi++) { ensureSpace(rowH); pdf.text(valLines[vi], marginX + labelW, y); y += rowH - 0.5; }
    }
    y += 2;
  }
  if (digest.source_url?.trim()) {
    writeLines(`Source: ${digest.source_url.trim()}`, { size: 8.5, color: 70, italic: true });
    y += 1;
  }

  const isLawStudent = digest.template_type === 'law_student';
  const issues = digest.issues || [];
  const authorities = digest.authorities || [];

  if (isLawStudent) {
    const titleCitation = [
      digest.case_title ? `Complete Case Title: ${digest.case_title}` : '',
      digest.gr_number ? `G.R. No.: ${digest.gr_number}` : '',
      digest.decision_date ? `Date of Promulgation: ${formatDate(digest.decision_date)}` : '',
      digest.ponente ? `Ponente: ${digest.ponente}` : '',
    ].filter(Boolean).join('\n');
    section('I. Title and Citation', `<p>${titleCitation.replace(/\n/g, '<br/>')}</p>`);
    section('II. Facts of the Case', digest.facts);
    section('III. Procedural History', digest.procedural_history);
    section('IV. Arguments / Contentions of the Parties', digest.arguments_contentions);
    // Issues
    if (!(profile?.hide_empty_sections) || issues.length > 0) {
      ensureSpace(12); pdf.setFont(font,'bold'); pdf.setFontSize(11); pdf.setTextColor(0);
      pdf.text('V. ISSUES', marginX, y); y+=1.5; pdf.setDrawColor(80); pdf.setLineWidth(0.2); pdf.line(marginX,y,pageWidth-marginX,y); y+=5;
      if (issues.length) issues.forEach((iss, idx) => { writeLines(`${idx+1}. ${decodeHtmlEntities(String(iss.issue_text||'').replace(/<[^>]*>/g,' ')).trim() || '[No issue text]'}`, { indent: 2, align: 'justify', extraGap: 1.5 }); });
      else writeLines('[No legal issues specified]', { size: 9, italic: true, color: 130 });
      y+=2;
    }
    if (!(profile?.hide_empty_sections) || issues.some(i=>hasRichContent(i.ruling_text))) {
      ensureSpace(12); pdf.setFont(font,'bold'); pdf.setFontSize(11); pdf.setTextColor(0);
      pdf.text('VI. RULING', marginX, y); y+=1.5; pdf.setDrawColor(80); pdf.setLineWidth(0.2); pdf.line(marginX,y,pageWidth-marginX,y); y+=5;
      if (issues.length) issues.forEach((iss, idx) => { writeLines(`${idx+1}.`, { bold: true, indent: 0, extraGap: 0 }); for (const b of htmlToBlocks(iss.ruling_text)) writeLines(b.text, { indent: 5, align: 'justify', extraGap: 1 }); y+=1; });
      else writeLines('[No ruling specified]', { size: 9, italic: true, color: 130 });
      y+=2;
    }
    section('VII. Ratio Decidendi / Legal Doctrines', digest.ratio_decidendi);
    if (hasRichContent(digest.disposition)) section('Disposition / Fallo', digest.disposition);
  } else {
    section('I. Statement of Facts', digest.facts);
    if (hasRichContent(digest.procedural_history) || !profile?.hide_empty_sections) section(hasRichContent(digest.procedural_history) ? 'II. Procedural History' : 'II. Procedural History', digest.procedural_history);
    const issueTitle = hasRichContent(digest.procedural_history) ? 'III. Issues & Ruling' : 'II. Issues & Ruling';
    if (!(profile?.hide_empty_sections) || issues.length > 0) {
      ensureSpace(12); pdf.setFont(font,'bold'); pdf.setFontSize(11); pdf.setTextColor(0);
      pdf.text(issueTitle.toUpperCase(), marginX, y); y+=1.5; pdf.setDrawColor(80); pdf.setLineWidth(0.2); pdf.line(marginX,y,pageWidth-marginX,y); y+=5;
      if (issues.length) issues.forEach((iss, idx) => {
        ensureSpace(10);
        pdf.setFont(font,'bold'); pdf.setFontSize(9); pdf.setTextColor(0);
        writeLines(`ISSUE ${idx+1}: ${decodeHtmlEntities(String(iss.issue_text||'').replace(/<[^>]*>/g,' ')).trim()}`, { size: 9, bold: true, indent: 2, align: 'justify', extraGap: 0.8 });
        pdf.setFont(font,'bold'); pdf.setFontSize(8); pdf.setTextColor(60);
        writeLines('RULING:', { size: 8, bold: true, indent: 6, extraGap: 0.2 });
        for (const b of htmlToBlocks(iss.ruling_text)) writeLines(b.text, { indent: 6, align: 'justify', extraGap: 1 });
        y += 1.5;
      });
      else writeLines('[No legal issues specified]', { size: 9, italic: true, color: 130 });
      y += 2;
    }
    if (hasRichContent(digest.ratio_decidendi)) section('Ratio Decidendi (Legal Reasoning)', digest.ratio_decidendi);
    if (hasRichContent(digest.doctrine)) section('Legal Doctrine / Syllabi', digest.doctrine);
    if (hasRichContent(digest.application_analysis)) section('Application & Legal Analysis', digest.application_analysis);
    if (hasRichContent(digest.disposition)) section('Final Court Disposition', digest.disposition);
  }

  // Authorities
  if (!(profile?.hide_empty_sections) || authorities.length > 0) {
    ensureSpace(16); pdf.setFont(font,'bold'); pdf.setFontSize(10.5); pdf.setTextColor(0);
    pdf.text('LEGAL BASIS / AUTHORITIES CITED', marginX, y); y+=1.8;
    pdf.setDrawColor(60); pdf.setLineWidth(0.25); pdf.line(marginX,y,pageWidth-marginX,y); y+=5;
    if (authorities.length) {
      authorities.forEach((a, i) => {
        ensureSpace(8);
        const head = [a.authority_title || 'Untitled authority', a.citation ? `- ${a.citation}` : '', a.authority_type ? `(${a.authority_type})` : ''].filter(Boolean).join(' ');
        writeLines(`${i + 1}. ${head}`, { size: 9.5, bold: false, indent: 2, align: 'left', extraGap: 0.4 });
        if (hasRichContent(a.relevant_provision)) {
          for (const b of htmlToBlocks(a.relevant_provision)) writeLines(b.text, { size: 9, italic: true, indent: 7, align: 'justify', extraGap: 0.5 });
        }
        if (a.notes?.trim()) writeLines(`Note: ${a.notes.trim()}`, { size: 9, indent: 7, color: 70, extraGap: 0.5 });
        y += 0.8;
      });
    } else {
      writeLines('No entry provided.', { size: 9.5, italic: true, color: 110, indent: 2 });
    }
    y += 2;
  }

  // Personal notes
  if (profile?.include_personal_notes !== false && hasRichContent(digest.personal_notes)) {
    ensureSpace(18);
    const noteBlocks = htmlToBlocks(digest.personal_notes);
    const noteText = pdfSafeText(noteBlocks.map(b => b.text).join(' '));
    pdf.setFont(font,'normal'); pdf.setFontSize(9);
    const noteLines = pdf.splitTextToSize(noteText, contentWidth - 10);
    const boxH = 12 + noteLines.length * 4.2;
    ensureSpace(boxH + 2);
    pdf.setDrawColor(190); pdf.setFillColor(252, 252, 250); pdf.rect(marginX, y - 3, contentWidth, boxH, 'FD');
    pdf.setFont(font,'bold'); pdf.setFontSize(9); pdf.setTextColor(30);
    pdf.text('PERSONAL NOTES / EXAM REMINDERS', marginX + 3, y + 1.5); y += 6.5;
    pdf.setTextColor(0);
    for (const b of noteBlocks) writeLines(b.text, { size: 9, indent: 3, align: 'justify', extraGap: 0.8 });
    y += 4;
  }

  // End mark
  ensureSpace(12);
  pdf.setDrawColor(120); pdf.setLineWidth(0.2); pdf.line(marginX, y, pageWidth - marginX, y); y += 4;
  pdf.setFont(font,'normal'); pdf.setFontSize(8); pdf.setTextColor(90);
  pdf.text(pdfSafeText('Prepared using LexStudious PH'), marginX, y);
  pdf.text(`Date generated: ${new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'})}`, pageWidth - marginX, y, { align: 'right' });

  // Apply headers/footers with total pages
  const total = pdf.getNumberOfPages();
  for (let i = 1; i <= total; i++) { pdf.setPage(i); drawHeaderFooter(i, total); }

  pdf.save(fileName);
}
