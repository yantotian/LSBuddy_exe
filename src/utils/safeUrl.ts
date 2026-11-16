export function isSafeUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function safeHref(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return isSafeUrl(trimmed) ? trimmed : undefined;
}
