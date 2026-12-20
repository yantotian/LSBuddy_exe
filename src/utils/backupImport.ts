import { supabase } from '@/db/client';
import { buildCitationKey } from '@/utils/legalCitationSync';

type BackupRow = Record<string, any>;

const OWNED_TABLES = [
  'subjects',
  'case_digests',
  'study_notes',
  'study_tasks',
  'examinations',
  'legal_citations',
  'study_documents',
  'bar_questions',
] as const;

const CHILD_TABLES = ['case_digest_issues', 'case_digest_authorities'] as const;

export const BACKUP_TABLES = [...OWNED_TABLES, ...CHILD_TABLES] as const;

export type BackupTableName = (typeof BACKUP_TABLES)[number];

export const TABLE_LABELS: Record<BackupTableName, string> = {
  subjects: 'Subjects',
  case_digests: 'Case digests',
  case_digest_issues: 'Digest issues',
  case_digest_authorities: 'Digest authorities',
  study_notes: 'Study notes',
  study_tasks: 'Study tasks',
  examinations: 'Examinations',
  legal_citations: 'Legal citations',
  study_documents: 'Library documents',
  bar_questions: 'Bar questions',
};

export interface BackupPreview {
  fileName: string;
  exportedAt: string | null;
  sourceUser: string | null;
  counts: Partial<Record<BackupTableName, number>>;
  total: number;
}

export interface ParsedBackup {
  preview: BackupPreview;
  rowsByTable: Record<BackupTableName, BackupRow[]>;
}

export interface ImportResult {
  inserted: Record<string, number>;
  skipped: Record<string, number>;
  totalInserted: number;
  errors: string[];
}

function emptyRows(): Record<BackupTableName, BackupRow[]> {
  return {
    subjects: [],
    case_digests: [],
    case_digest_issues: [],
    case_digest_authorities: [],
    study_notes: [],
    study_tasks: [],
    examinations: [],
    legal_citations: [],
    study_documents: [],
    bar_questions: [],
  };
}

function asRows(value: unknown): BackupRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is BackupRow => !!row && typeof row === 'object' && !Array.isArray(row));
}

function dedupeById(rows: BackupRow[]): BackupRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (!row.id) return true;
    const id = String(row.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function parseBackupFile(text: string, fileName: string): ParsedBackup {
  let payload: any;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON. Choose a JSON backup downloaded from LexStudious.');
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('The backup file must contain a JSON object.');
  }

  const data = payload.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The backup file is missing its "data" section.');
  }

  const rowsByTable = emptyRows();
  for (const table of OWNED_TABLES) {
    rowsByTable[table] = dedupeById(asRows(data[table]));
  }

  for (const digest of rowsByTable.case_digests) {
    rowsByTable.case_digest_issues.push(
      ...asRows(digest.case_digest_issues).map((row) => ({ case_digest_id: digest.id, ...row })),
    );
    rowsByTable.case_digest_authorities.push(
      ...asRows(digest.case_digest_authorities).map((row) => ({ case_digest_id: digest.id, ...row })),
    );
    delete digest.case_digest_issues;
    delete digest.case_digest_authorities;
  }
  rowsByTable.case_digest_issues = dedupeById(rowsByTable.case_digest_issues);
  rowsByTable.case_digest_authorities = dedupeById(rowsByTable.case_digest_authorities);

  const counts: Partial<Record<BackupTableName, number>> = {};
  let total = 0;
  for (const table of BACKUP_TABLES) {
    const count = rowsByTable[table].length;
    if (count > 0) {
      counts[table] = count;
      total += count;
    }
  }

  if (total === 0) {
    throw new Error('No LexStudious study records were found in this backup.');
  }

  return {
    rowsByTable,
    preview: {
      fileName,
      exportedAt: typeof payload.exported_at === 'string' ? payload.exported_at : null,
      sourceUser: typeof payload.user_username === 'string' ? payload.user_username : null,
      counts,
      total,
    },
  };
}

function sanitizeOwnedRow(row: BackupRow, userId: string): BackupRow {
  const next: BackupRow = { ...row, user_id: userId };
  delete next.case_digest_issues;
  delete next.case_digest_authorities;
  if (!next.id) delete next.id;
  return next;
}

function idsFrom(rows: BackupRow[]): string[] {
  return rows.map((row) => String(row.id)).filter((id) => id && id !== 'undefined');
}

export async function mergeBackup(backup: ParsedBackup, userId: string): Promise<ImportResult> {
  const result: ImportResult = { inserted: {}, skipped: {}, totalInserted: 0, errors: [] };
  const candidates = emptyRows();
  const existing: Record<BackupTableName, Set<string>> = {
    subjects: new Set(),
    case_digests: new Set(),
    case_digest_issues: new Set(),
    case_digest_authorities: new Set(),
    study_notes: new Set(),
    study_tasks: new Set(),
    examinations: new Set(),
    legal_citations: new Set(),
    study_documents: new Set(),
    bar_questions: new Set(),
  };

  for (const table of OWNED_TABLES) {
    candidates[table] = dedupeById(backup.rowsByTable[table].map((row) => sanitizeOwnedRow(row, userId)));
  }
  for (const table of CHILD_TABLES) {
    candidates[table] = dedupeById(backup.rowsByTable[table].map((row) => ({ ...row })));
  }

  for (const table of OWNED_TABLES) {
    const { data, error } = await supabase.from(table).select('id').eq('user_id', userId);
    if (error) {
      result.errors.push(`${TABLE_LABELS[table]}: ${error.message}`);
      continue;
    }
    for (const row of data || []) {
      if (row?.id) existing[table].add(String(row.id));
    }
  }

  const parentDigestIds = new Set([...existing.case_digests, ...idsFrom(candidates.case_digests)]);
  if (parentDigestIds.size > 0) {
    const digestIds = [...parentDigestIds];
    for (const table of CHILD_TABLES) {
      const { data, error } = await supabase.from(table).select('id,case_digest_id').in('case_digest_id', digestIds);
      if (error) {
        result.errors.push(`${TABLE_LABELS[table]}: ${error.message}`);
        continue;
      }
      for (const row of data || []) {
        if (row?.id) existing[table].add(String(row.id));
      }
    }
  }

  const subjectIds = new Set([...existing.subjects, ...idsFrom(candidates.subjects)]);
  const digestIds = new Set([...existing.case_digests, ...idsFrom(candidates.case_digests)]);

  for (const table of BACKUP_TABLES) {
    result.inserted[table] = 0;
    result.skipped[table] = 0;
    candidates[table] = candidates[table].filter((row) => {
      if (row.id && existing[table].has(String(row.id))) {
        result.skipped[table] += 1;
        return false;
      }
      if (table !== 'subjects' && table !== 'case_digest_issues' && table !== 'case_digest_authorities') {
        if (row.subject_id && !subjectIds.has(String(row.subject_id))) row.subject_id = null;
      }
      if (table === 'study_notes' && row.case_digest_id && !digestIds.has(String(row.case_digest_id))) {
        row.case_digest_id = null;
      }
      if (CHILD_TABLES.includes(table as (typeof CHILD_TABLES)[number])) {
        if (!row.case_digest_id || !digestIds.has(String(row.case_digest_id))) {
          result.skipped[table] += 1;
          return false;
        }
      }
      return true;
    });
  }

  // Consolidate legal citations by citation_key (no duplicates) and remap digest-authority links.
  const existingCitationRows = (await supabase.from('legal_citations').select('*').eq('user_id', userId)).data || [];
  const citationIdByKey = new Map<string, string>();
  for (const row of existingCitationRows as any[]) {
    const key = row.citation_key || buildCitationKey(row);
    if (key && row.id) citationIdByKey.set(key, String(row.id));
  }
  // dedupe candidate citations
  const dedupedCitations: BackupRow[] = [];
  for (const row of candidates.legal_citations) {
    const key = row.citation_key || buildCitationKey(row);
    row.citation_key = key;
    const existingId = citationIdByKey.get(key);
    if (existingId) {
      // remap any authority in backup pointing to this citation row id
      for (const a of candidates.case_digest_authorities) {
        if (row.id && a.legal_citation_id === row.id) a.legal_citation_id = existingId;
      }
      result.skipped.legal_citations += 1;
      continue;
    }
    citationIdByKey.set(key, String(row.id || ''));
    dedupedCitations.push(row);
  }
  candidates.legal_citations = dedupedCitations;

  // if authority has no legal_citation_id but matches a known citation key, link it
  for (const a of candidates.case_digest_authorities) {
    if (a.legal_citation_id) continue;
    const key = buildCitationKey(a);
    const cid = citationIdByKey.get(key);
    if (cid) a.legal_citation_id = cid;
  }

  const insertOrder: BackupTableName[] = [
    'subjects',
    'case_digests',
    'legal_citations',
    'case_digest_issues',
    'case_digest_authorities',
    'study_notes',
    'study_tasks',
    'examinations',
    'study_documents',
  ];

  for (const table of insertOrder) {
    const rows = candidates[table];
    if (rows.length === 0) continue;
    let { error } = await supabase.from(table).insert(rows);
    if (error && (table === 'legal_citations' || table === 'case_digest_authorities')) {
      const msg = String((error as any)?.message || '').toLowerCase();
      if (msg.includes('citation_key') || msg.includes('legal_citation_id')) {
        const stripped = rows.map((r) => {
          const n = { ...r };
          if (table === 'legal_citations') delete n.citation_key;
          if (table === 'case_digest_authorities') delete n.legal_citation_id;
          return n;
        });
        const retry = await supabase.from(table).insert(stripped);
        error = retry.error as any;
      }
    }
    if (error) {
      result.errors.push(`${TABLE_LABELS[table]}: ${error.message}`);
      continue;
    }
    // record inserted citation ids for later authority remap (when row had no id, we can't map; best-effort)
    if (table === 'legal_citations') {
      for (const r of rows) {
        const key = r.citation_key || buildCitationKey(r);
        if (key && r.id) citationIdByKey.set(key, String(r.id));
      }
      for (const a of candidates.case_digest_authorities) {
        if (a.legal_citation_id) continue;
        const key = buildCitationKey(a);
        const cid = citationIdByKey.get(key);
        if (cid) a.legal_citation_id = cid;
      }
    }
    result.inserted[table] = rows.length;
    result.totalInserted += rows.length;
  }

  return result;
}
