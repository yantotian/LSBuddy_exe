import Dexie, { type Table } from 'dexie';

export const LOCAL_TABLES = [
  'profiles',
  'subjects',
  'case_digests',
  'case_digest_issues',
  'case_digest_authorities',
  'study_notes',
  'study_tasks',
  'examinations',
  'legal_citations',
  'study_documents',
  'flashcards',
  'legal_maxims',
  'bar_questions',
] as const;

export type LocalTableName = (typeof LOCAL_TABLES)[number];
export type MutationOperation = 'insert' | 'update' | 'delete';
export type OutboxStatus = 'pending' | 'syncing' | 'failed' | 'conflicted';
export type SyncStatus = 'synced' | 'pending';

export interface OfflineFilter {
  type: 'eq' | 'in' | 'ilike' | 'or' | 'is';
  column: string;
  value: string;
  op?: string;
}

export interface OutboxEntry {
  seq?: number;
  id: string;
  table: LocalTableName;
  operation: MutationOperation;
  method: 'POST' | 'PATCH' | 'DELETE';
  path: string;
  payload?: unknown;
  filters: OfflineFilter[];
  userId?: string | null;
  baseUpdatedAt?: string;
  status: OutboxStatus;
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConflictRecord {
  id: string;
  table: LocalTableName;
  recordId: string;
  kind: 'update-update' | 'create-create';
  localRecord: LocalRecord;
  remoteRecord: LocalRecord;
  baseUpdatedAt?: string;
  localUpdatedAt?: string;
  remoteUpdatedAt?: string;
  userId?: string | null;
  detectedAt: string;
  resolvedAt?: string;
  resolution?: 'keep-local' | 'keep-remote';
}

export interface CachedFile {
  id: string;
  bucket: string;
  path: string;
  blob: Blob;
  mimeType: string;
  size: number;
  cachedAt: string;
  userId?: string | null;
}

export interface PendingUpload {
  id: string;
  bucket: string;
  path: string;
  fileName: string;
  mimeType: string;
  size: number;
  userId?: string | null;
  status: 'pending' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export type LocalRecord = Record<string, any> & {
  id: string;
  sync_status?: SyncStatus;
};

class LexStudiousLocalDb extends Dexie {
  profiles!: Table<LocalRecord, string>;
  subjects!: Table<LocalRecord, string>;
  case_digests!: Table<LocalRecord, string>;
  case_digest_issues!: Table<LocalRecord, string>;
  case_digest_authorities!: Table<LocalRecord, string>;
  study_notes!: Table<LocalRecord, string>;
  study_tasks!: Table<LocalRecord, string>;
  examinations!: Table<LocalRecord, string>;
  legal_citations!: Table<LocalRecord, string>;
  study_documents!: Table<LocalRecord, string>;
  flashcards!: Table<LocalRecord, string>;
  legal_maxims!: Table<LocalRecord, string>;
  bar_questions!: Table<LocalRecord, string>;
  outbox!: Table<OutboxEntry, number>;
  conflicts!: Table<ConflictRecord, string>;
  fileCache!: Table<CachedFile, string>;
  pendingUploads!: Table<PendingUpload, string>;

  constructor() {
    super('lexstudious-local');
    const stores = {
      profiles: 'id',
      subjects: 'id,user_id,updated_at',
      case_digests: 'id,user_id,subject_id,updated_at',
      case_digest_issues: 'id,case_digest_id,created_at',
      case_digest_authorities: 'id,case_digest_id,created_at',
      study_notes: 'id,user_id,subject_id,case_digest_id,updated_at',
      study_tasks: 'id,user_id,subject_id,updated_at',
      examinations: 'id,user_id,subject_id,updated_at',
      legal_citations: 'id,user_id,subject_id,updated_at',
      study_documents: 'id,user_id,subject_id,updated_at',
      flashcards: 'id,user_id,subject_id,updated_at',
      legal_maxims: 'id,user_id,subject_id,updated_at',
      bar_questions: 'id,user_id,subject_id,updated_at',
      outbox: '++seq,id,table,status,createdAt,userId',
    };
    this.version(1).stores(stores);
    this.version(2).stores({
      ...stores,
      conflicts: 'id,table,recordId,detectedAt,userId',
    });
    this.version(3).stores({
      ...stores,
      conflicts: 'id,table,recordId,detectedAt,userId',
      fileCache: 'id,bucket,path,cachedAt,userId',
      pendingUploads: 'id,bucket,path,status,createdAt,userId',
    });
    this.version(4).stores({
      ...stores,
      conflicts: 'id,table,recordId,detectedAt,userId',
      fileCache: 'id,bucket,path,cachedAt,userId',
      pendingUploads: 'id,bucket,path,status,createdAt,userId',
    });
    this.version(5).stores({
      ...stores,
      conflicts: 'id,table,recordId,detectedAt,userId',
      fileCache: 'id,bucket,path,cachedAt,userId',
      pendingUploads: 'id,bucket,path,status,createdAt,userId',
      bar_questions: 'id,user_id,subject_id,updated_at',
    });
  }
}

export const localDb = new LexStudiousLocalDb();

export function nowIso(): string {
  return new Date().toISOString();
}

export function generateId(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function isLocalTable(table: string): table is LocalTableName {
  return (LOCAL_TABLES as readonly string[]).includes(table);
}

function tableStore(table: string): Table<LocalRecord, string> {
  return (localDb as unknown as Record<string, Table<LocalRecord, string>>)[table];
}

export function withSyncStatus(rows: LocalRecord[], status: SyncStatus = 'synced'): LocalRecord[] {
  return rows.map((row) => ({ ...row, sync_status: status }));
}

export function mergeRemoteRows(localRows: LocalRecord[], remoteRows: LocalRecord[]): LocalRecord[] {
  const localById = new Map(localRows.map((row) => [row.id, row]));
  const merged: LocalRecord[] = [];
  for (const remote of remoteRows) {
    const local = localById.get(remote.id);
    if (local?.sync_status === 'pending') continue;
    merged.push({ ...remote, sync_status: 'synced' });
  }
  return merged;
}

function timestampValue(value?: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function detectConflict(
  localRow: LocalRecord | undefined,
  remoteRow: LocalRecord | undefined,
  baseUpdatedAt?: string
): 'update-update' | 'create-create' | null {
  if (!localRow || !remoteRow) return null;
  const localTime = timestampValue(localRow.updated_at);
  const remoteTime = timestampValue(remoteRow.updated_at);
  const baseTime = timestampValue(baseUpdatedAt);
  if (localTime === null || remoteTime === null || baseTime === null) return null;
  if (remoteTime > baseTime && localTime > baseTime && remoteTime > localTime) return 'update-update';
  return null;
}

export async function cacheRows(table: string, rows: LocalRecord[]): Promise<void> {
  if (!isLocalTable(table) || rows.length === 0) return;
  if (rows.some((row) => row == null || row.id == null)) return;
  const store = tableStore(table);
  const existing = await store.where('id').anyOf(rows.map((row) => row.id)).toArray();
  const existingById = new Map(existing.map((row) => [row.id, row]));
  for (const remote of rows) {
    const local = existingById.get(remote.id);
    const localTime = timestampValue(local?.updated_at);
    const remoteTime = timestampValue(remote.updated_at);
    if (local?.sync_status === 'pending' && localTime !== null && remoteTime !== null && remoteTime > localTime) {
      await recordConflict({
        table,
        recordId: remote.id,
        kind: 'update-update',
        localRecord: local,
        remoteRecord: remote,
        localUpdatedAt: local.updated_at,
        remoteUpdatedAt: remote.updated_at,
        userId: local.user_id || null,
      });
    }
  }
  const merged = mergeRemoteRows(existing, withSyncStatus(rows, 'synced'));
  if (merged.length > 0) await store.bulkPut(merged);
}

export async function markSyncedRows(table: string, rows: LocalRecord[]): Promise<void> {
  if (!isLocalTable(table) || rows.length === 0) return;
  await tableStore(table).bulkPut(withSyncStatus(rows, 'synced'));
}

export async function listCachedRows(table: string): Promise<LocalRecord[]> {
  if (!isLocalTable(table)) return [];
  return await tableStore(table).toArray();
}

function matchesValue(record: LocalRecord, column: string, value: string): boolean {
  const actual = record[column];
  if (actual == null) return false;
  if (typeof actual === 'boolean') return String(actual) === value;
  return String(actual) === value;
}

function ilikeMatches(record: LocalRecord, column: string, pattern: string): boolean {
  const actual = record[column];
  if (actual == null) return false;
  const regexSource = String(pattern)
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  return new RegExp(`^${regexSource}$`, 'i').test(String(actual));
}

export function matchesFilters(record: LocalRecord, filters: OfflineFilter[]): boolean {
  const andFilters = filters.filter((filter) => filter.type !== 'or');
  const orFilters = filters.filter((filter) => filter.type === 'or');
  const andMatches = andFilters.every((filter) => {
    if (filter.type === 'is') return record[filter.column] == null;
    if (filter.type === 'eq') return matchesValue(record, filter.column, filter.value);
    if (filter.type === 'in') {
      const expected = filter.value.split(',').map((item) => item.trim());
      return expected.some((value) => matchesValue(record, filter.column, value));
    }
    if (filter.type === 'ilike') return ilikeMatches(record, filter.column, filter.value);
    return true;
  });
  if (!andMatches) return false;
  if (orFilters.length === 0) return true;
  return orFilters.some((filter) => {
    if (filter.op === 'is') return record[filter.column] == null;
    if (filter.op === 'ilike') return ilikeMatches(record, filter.column, filter.value);
    return matchesValue(record, filter.column, filter.value);
  });
}

export async function queryLocalRows(
  table: string,
  filters: OfflineFilter[] = [],
  orderColumn?: string,
  ascending = true,
  limit?: number
): Promise<LocalRecord[]> {
  const rows = await listCachedRows(table);
  let filtered = rows.filter((row) => matchesFilters(row, filters));
  if (orderColumn) {
    filtered = [...filtered].sort((a, b) => {
      const av = a[orderColumn];
      const bv = b[orderColumn];
      if (av == null && bv == null) return 0;
      if (av == null) return ascending ? -1 : 1;
      if (bv == null) return ascending ? 1 : -1;
      const result = String(av).localeCompare(String(bv), undefined, { numeric: true });
      return ascending ? result : -result;
    });
  }
  if (limit !== undefined) {
    if (limit <= 0) return [];
    filtered = filtered.slice(0, limit);
  }
  return filtered;
}

const USER_OWNED_LOCAL_TABLES = new Set<LocalTableName>([
  'subjects',
  'case_digests',
  'study_notes',
  'study_tasks',
  'examinations',
  'legal_citations',
  'study_documents',
  'flashcards',
  'legal_maxims',
  'bar_questions',
]);

function ensureRowMetadata(table: string, row: Record<string, any>, userId?: string | null): LocalRecord {
  const timestamp = nowIso();
  return {
    ...row,
    id: String(row.id || generateId()),
    ...(userId && isLocalTable(table) && USER_OWNED_LOCAL_TABLES.has(table) && row.user_id === undefined ? { user_id: userId } : {}),
    created_at: row.created_at || timestamp,
    updated_at: row.updated_at || timestamp,
    sync_status: 'pending',
  } as LocalRecord;
}

export async function applyLocalInsert(
  table: string,
  payload: Record<string, any> | Record<string, any>[],
  userId?: string | null
): Promise<LocalRecord[]> {
  if (!isLocalTable(table)) return [];
  const rows = (Array.isArray(payload) ? payload : [payload]).map((row) => ensureRowMetadata(table, row, userId));
  await tableStore(table).bulkPut(rows);
  return rows;
}

export async function applyLocalUpdate(
  table: string,
  payload: Record<string, any>,
  filters: OfflineFilter[],
  userId?: string | null
): Promise<LocalRecord[]> {
  if (!isLocalTable(table) || filters.length === 0) return [];
  const timestamp = nowIso();
  const patch = {
    ...payload,
    updated_at: timestamp,
    sync_status: 'pending',
  } as Record<string, any>;
  if (userId && table !== 'profiles' && table !== 'case_digest_issues' && table !== 'case_digest_authorities') {
    patch.user_id = patch.user_id || userId;
  }
  const affected = await queryLocalRows(table, filters);
  const updated = affected.map((row) => ({ ...row, ...patch }) as LocalRecord);
  if (updated.length > 0) await tableStore(table).bulkPut(updated);
  return updated;
}

export async function applyLocalDelete(table: string, filters: OfflineFilter[]): Promise<LocalRecord[]> {
  if (!isLocalTable(table) || filters.length === 0) return [];
  const affected = await queryLocalRows(table, filters);
  if (affected.length > 0) {
    await tableStore(table).bulkDelete(affected.map((row) => row.id));
  }
  return affected;
}

export async function enqueueOutbox(entry: Omit<OutboxEntry, 'seq' | 'id' | 'status' | 'attempts' | 'createdAt' | 'updatedAt'>): Promise<OutboxEntry> {
  const timestamp = nowIso();
  const full: OutboxEntry = {
    id: generateId(),
    ...entry,
    status: 'pending',
    attempts: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const seq = await localDb.outbox.add(full);
  full.seq = seq as number;
  return full;
}

export async function getOutboxEntries(status: OutboxStatus = 'pending'): Promise<OutboxEntry[]> {
  return await localDb.outbox.where('status').equals(status).sortBy('seq');
}

export async function updateOutboxEntry(entry: OutboxEntry, patch: Partial<OutboxEntry>): Promise<OutboxEntry> {
  const updated = { ...entry, ...patch, updatedAt: nowIso() };
  if (updated.seq !== undefined) {
    await localDb.outbox.put(updated);
  } else {
    const found = await localDb.outbox.where('id').equals(entry.id).first();
    if (found?.seq !== undefined) {
      updated.seq = found.seq;
      await localDb.outbox.put(updated);
    }
  }
  return updated;
}

export async function removeOutboxEntry(entry: OutboxEntry): Promise<void> {
  if (entry.seq !== undefined) {
    await localDb.outbox.delete(entry.seq);
    return;
  }
  const found = await localDb.outbox.where('id').equals(entry.id).first();
  if (found?.seq !== undefined) await localDb.outbox.delete(found.seq);
}

export async function recordConflict(conflict: Omit<ConflictRecord, 'id' | 'detectedAt'>): Promise<ConflictRecord> {
  const full: ConflictRecord = {
    id: generateId(),
    ...conflict,
    detectedAt: nowIso(),
  };
  await localDb.conflicts.add(full);
  return full;
}

export async function listConflicts(userId?: string | null): Promise<ConflictRecord[]> {
  const all = await localDb.conflicts.toArray();
  return all
    .filter((conflict) => !userId || !conflict.userId || conflict.userId === userId)
    .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
}

export async function resolveConflict(conflict: ConflictRecord, resolution: 'keep-local' | 'keep-remote'): Promise<ConflictRecord> {
  const updated = { ...conflict, resolvedAt: nowIso(), resolution };
  await localDb.conflicts.put(updated);
  if (isLocalTable(conflict.table)) {
    if (resolution === 'keep-remote') {
      await tableStore(conflict.table).put({ ...conflict.remoteRecord, sync_status: 'synced' });
      await discardOutboxForRecord(conflict.table, conflict.recordId);
    } else {
      await tableStore(conflict.table).put({ ...conflict.localRecord, sync_status: 'pending' });
      await requeueOutboxForRecord(conflict.table, conflict.recordId);
    }
  }
  return updated;
}

function outboxPayloadIds(payload: unknown): string[] {
  if (Array.isArray(payload)) {
    return payload.map((row: any) => row?.id).filter(Boolean).map(String);
  }
  if (payload && typeof payload === 'object' && 'id' in payload) {
    return [String((payload as Record<string, any>).id)];
  }
  return [];
}

async function outboxEntriesForRecord(table: string, recordId: string): Promise<OutboxEntry[]> {
  const entries = await localDb.outbox.toArray();
  return entries.filter((entry) => {
    if (entry.table !== table) return false;
    if (outboxPayloadIds(entry.payload).includes(recordId)) return true;
    return entry.filters.some((filter) => filter.type === 'eq' && filter.column === 'id' && filter.value === recordId);
  });
}

export async function discardOutboxForRecord(table: string, recordId: string): Promise<void> {
  const matching = await outboxEntriesForRecord(table, recordId);
  if (matching.length > 0) {
    await localDb.outbox.bulkDelete(matching.map((entry) => entry.seq as number));
  }
}

export async function requeueOutboxForRecord(table: string, recordId: string): Promise<void> {
  const matching = await outboxEntriesForRecord(table, recordId);
  for (const entry of matching) {
    await updateOutboxEntry(entry, { status: 'pending', lastError: undefined });
  }
}

export function fileCacheId(bucket: string, path: string): string {
  return `${bucket}/${path.replace(/^\/+/, '')}`;
}

export async function cacheFile(bucket: string, path: string, blob: Blob, userId?: string | null): Promise<CachedFile> {
  const cleanPath = path.replace(/^\/+/, '');
  const cached: CachedFile = {
    id: fileCacheId(bucket, cleanPath),
    bucket,
    path: cleanPath,
    blob,
    mimeType: blob.type || 'application/octet-stream',
    size: blob.size,
    cachedAt: nowIso(),
    userId: userId || null,
  };
  await localDb.fileCache.put(cached);
  return cached;
}

export async function getCachedFile(bucket: string, path: string): Promise<CachedFile | undefined> {
  return await localDb.fileCache.get(fileCacheId(bucket, path));
}

export async function listCachedFiles(userId?: string | null): Promise<CachedFile[]> {
  const all = await localDb.fileCache.toArray();
  return all
    .filter((file) => !userId || !file.userId || file.userId === userId)
    .sort((a, b) => b.cachedAt.localeCompare(a.cachedAt));
}

export async function deleteCachedFile(bucket: string, path: string): Promise<void> {
  await localDb.fileCache.delete(fileCacheId(bucket, path));
}

export async function enqueuePendingUpload(input: Omit<PendingUpload, 'id' | 'status' | 'attempts' | 'createdAt' | 'updatedAt'>): Promise<PendingUpload> {
  const timestamp = nowIso();
  const entry: PendingUpload = {
    id: generateId(),
    ...input,
    status: 'pending',
    attempts: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await localDb.pendingUploads.add(entry);
  return entry;
}

export async function listPendingUploads(userId?: string | null): Promise<PendingUpload[]> {
  const all = await localDb.pendingUploads.toArray();
  return all
    .filter((entry) => !userId || !entry.userId || entry.userId === userId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updatePendingUpload(entry: PendingUpload, patch: Partial<PendingUpload>): Promise<PendingUpload> {
  const updated = { ...entry, ...patch, updatedAt: nowIso() };
  await localDb.pendingUploads.put(updated);
  return updated;
}

export async function removePendingUpload(entry: PendingUpload): Promise<void> {
  await localDb.pendingUploads.delete(entry.id);
}

export async function clearLocalData(): Promise<void> {
  await Promise.all(LOCAL_TABLES.map((table) => tableStore(table).clear()));
  await localDb.outbox.clear();
  await localDb.conflicts.clear();
  await localDb.fileCache.clear();
  await localDb.pendingUploads.clear();
}
