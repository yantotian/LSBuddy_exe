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

const DANGEROUS_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'noscript', 'template',
]);

function isUnsafeUrl(value: string): boolean {
  const normalized = value.trim().replace(/[\u0000-\u001f\u007f\s]+/g, '').toLowerCase();
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html')
  );
}

export function sanitizeRichText(html: string | null | undefined): string {
  const raw = String(html ?? '');
  if (!raw) return '';

  if (typeof DOMParser === 'undefined' || typeof document === 'undefined') {
    let s = raw.replace(/<\s*(script|style|iframe|object|embed|link|meta|base|form|noscript|template)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    s = s.replace(/<\s*(script|style|iframe|object|embed|link|meta|base|form|noscript|template)\b[^>]*\/?>/gi, '');
    let prev = '';
    while (prev !== s) {
      prev = s;
      s = s.replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    }
    s = s.replace(/\s(href|src|action|formaction|xlink:href)\s*=\s*(")\s*(?:javascript|vbscript):[^"]*"/gi, ' $1=$2#$2');
    s = s.replace(/\s(href|src|action|formaction|xlink:href)\s*=\s*(')\s*(?:javascript|vbscript):[^']*'/gi, " $1=$2#$2");
    s = s.replace(/\s(href|src|action|formaction|xlink:href)\s*=\s*(?:javascript|vbscript):[^\s>]*/gi, ' $1="#"');
    return s;
  }

  const doc = new DOMParser().parseFromString(`<div>${raw}</div>`, 'text/html');
  const container = doc.body.firstElementChild;
  if (!container) return '';

  const elements = Array.from(container.querySelectorAll('*'));
  for (const el of elements) {
    const tag = el.tagName.toLowerCase();
    if (DANGEROUS_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value;
      if (name.startsWith('on') || name === 'srcdoc') {
        el.removeAttribute(attr.name);
        continue;
      }
      if ((name === 'href' || name === 'src' || name === 'action' || name === 'formaction' || name === 'xlink:href') && isUnsafeUrl(value)) {
        el.removeAttribute(attr.name);
      }
    }
  }

  return container.innerHTML;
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
  return sanitizeRichText(raw);
}

export function stripRichTextFormatting(html: string | null | undefined): string {
  const plain = richTextToPlainText(html);
  if (!plain) return '';
  return normalizeRichText(plain);
}
