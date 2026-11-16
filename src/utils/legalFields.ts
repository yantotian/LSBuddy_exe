export const DEFAULT_LEGAL_FIELDS = [
  'Civil Law',
  'Constitutional Law',
  'Criminal Law',
  'Remedial Law',
  'Commercial Law',
  'Labor Law',
  'Legal Ethics',
];

export function legalFieldsStorageKey(userId?: string | null): string {
  return userId ? `lexstudious.legal_fields.${userId}` : 'lexstudious.legal_fields';
}

export function loadLegalFields(userId?: string | null): string[] {
  try {
    const raw = localStorage.getItem(legalFieldsStorageKey(userId));
    if (!raw) return [...DEFAULT_LEGAL_FIELDS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_LEGAL_FIELDS];
    return parsed.map((v) => String(v)).filter((v) => v.trim().length > 0);
  } catch {
    return [...DEFAULT_LEGAL_FIELDS];
  }
}

export function saveLegalFields(fields: string[], userId?: string | null): void {
  try {
    localStorage.setItem(legalFieldsStorageKey(userId), JSON.stringify(fields));
  } catch {
    /* best-effort */
  }
}
