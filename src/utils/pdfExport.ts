import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

const PAGE_FORMATS: Record<'A4' | 'Letter' | 'Legal', [number, number]> = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
};

const PAGE_MARGIN_X_MM = 12.7; // 0.5 in
const PAGE_MARGIN_Y_MM = 12.7; // 0.5 in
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
  if (!text) return '';
  if (pdf.getTextWidth(text) <= maxWidth) return text;

  let truncated = text;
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

  const documentTitle = meta.title?.trim() || 'Document';
  const grNumber = meta.grNumber?.trim() || '';
  const subject = meta.subject?.trim() || 'Document';
  const author = meta.author?.trim() || 'LexStudious PH';
  const footerLabel = meta.footerLabel?.trim() || 'LexStudious PH';
  const totalPages = slices.length;
  const headerTextY = PAGE_MARGIN_Y_MM - 6.5;
  const headerLineY = PAGE_MARGIN_Y_MM - 3.5;
  const footerLineY = pageHeight - PAGE_MARGIN_Y_MM + 3.5;
  const footerTextY = pageHeight - PAGE_MARGIN_Y_MM + 6.5;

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
