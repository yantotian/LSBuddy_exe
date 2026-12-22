export function isRichTextEmpty(html: string | null | undefined): boolean {
  if (!html) return true;
  let normalized = String(html)
    .replace(/<br\s*\/?>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/<p>\s*<\/p>/gi, '');

  let previous: string;
  do {
    previous = normalized;
    normalized = normalized.replace(/<[^>]*>/g, '');
  } while (normalized !== previous);

  normalized = normalized.trim();
  return normalized.length === 0;
}

export function richTextToPlainText(html: string | null | undefined): string {
  if (!html) return '';
  const raw = String(html);
  if (!/<[a-z][\s\S]*>/i.test(raw)) return raw;
  const withBreaks = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ');
  let text = withBreaks;
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<[^>]*>/g, '');
  } while (text !== previous);
  const doc = typeof document !== 'undefined' ? document.createElement('textarea') : null;
  if (doc) {
    doc.innerHTML = text;
    return doc.value.replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }
  const entities: Record<string, string> = {
    '&nbsp;': ' ',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&amp;': '&',
  };
  return text.replace(/&(nbsp|lt|gt|quot|amp|#39);/g, (m) => entities[m] ?? m).trim();
}

export function normalizeRichText(html: string | null | undefined): string {
  const raw = (html ?? '').trim();
  if (!raw) return '';
  if (!/<[a-z][\s\S]*>/i.test(raw)) {
    const escaped = raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br />');
    return `<p>${escaped}</p>`;
  }
  return raw;
}

export function stripRichTextFormatting(html: string | null | undefined): string {
  const plain = richTextToPlainText(html);
  if (!plain) return '';
  return normalizeRichText(plain);
}
