import { createClient, type Session as SupabaseSession } from '@supabase/supabase-js';
import {
  applyLocalDelete,
  applyLocalInsert,
  applyLocalUpdate,
  cacheFile,
  cacheRows,
  clearLocalData,
  deleteCachedFile,
  detectConflict,
  enqueueOutbox,
  enqueuePendingUpload,
  getCachedFile,
  getOutboxEntries,
  isLocalTable,
  listPendingUploads,
  markSyncedRows,
  type OfflineFilter,
  queryLocalRows,
  recordConflict,
  removeOutboxEntry,
  removePendingUpload,
  updateOutboxEntry,
  updatePendingUpload,
} from '@/offline/localDb';
import { version as packageVersion } from '../../package.json';

const STORAGE_KEY = 'lexstudious.auth.session';

/**
 * Base URL for supabase-js.
 * - VITE_SUPABASE_URL: absolute URL (GitHub Pages → hosted Supabase; Fedora → same origin)
 * - VITE_API_BASE_URL: absolute or relative URL for the Express backend only
 * - Empty/missing → same origin (Fedora Server single-process deployment)
 *
 * supabase-js rejects relative URLs, so empty becomes location.origin in the
 * browser and http://127.0.0.1:7777 during SSR/tests.
 */
function resolveBaseUrl(): string {
  const explicit =
    (import.meta.env?.VITE_SUPABASE_URL as string | undefined)?.trim() ||
    (import.meta.env?.VITE_API_BASE_URL as string | undefined)?.trim() ||
    '';
  if (explicit) return explicit.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'http://127.0.0.1:7777';
}

export const SUPABASE_URL: string = resolveBaseUrl();

export const SUPABASE_PUBLISHABLE_KEY: string =
  (import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  'sb_publishable_ym7hxT-vTDVlQkwxrVaVuw_F_ZsUzyI';

export const API_BASE_URL = SUPABASE_URL;

const JURIS_API_BASE_URL: string =
  (import.meta.env?.VITE_JURIS_API_BASE_URL as string | undefined)?.trim()?.replace(/\/+$/, '') ||
  'https://juris.ph/api/v1';
const JURIS_QDRANT_BASE_URL: string =
  (import.meta.env?.VITE_JURIS_QDRANT_BASE_URL as string | undefined)?.trim()?.replace(/\/+$/, '') ||
  'https://juris.ph/api/qdrant';

/** Hosted Supabase has no custom /api/juris or /api/qdrant Express routes. */
function usesHostedSupabase(): boolean {
  return /\.supabase\.co$/i.test(new URL(SUPABASE_URL).hostname);
}

const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storageKey: STORAGE_KEY,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export const CLIENT_VERSION: string = String(packageVersion || '0.1.0');

export interface VersionInfo {
  version: string;
  apiVersion: string;
  minimumClientVersion: string;
  maintenanceMode: boolean;
}

function parseClientVersion(value: string): number[] {
  return String(value || '0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((part) => parseInt(part.replace(/\D/g, ''), 10) || 0);
}

export function compareClientSemver(a: string, b: string): number {
  const left = parseClientVersion(a);
  const right = parseClientVersion(b);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function fetchVersionInfo(): Promise<VersionInfo | null> {
  try {
    const { res, body } = await request('/api/system/version');
    if (!res.ok) return null;
    return {
      version: String(body?.version || CLIENT_VERSION),
      apiVersion: String(body?.apiVersion || '1'),
      minimumClientVersion: String(body?.minimumClientVersion || CLIENT_VERSION),
      maintenanceMode: !!body?.maintenanceMode,
    };
  } catch {
    return null;
  }
}

function resolveUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = SUPABASE_URL || '';
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

function jurisDirectUrl(path: string): string | null {
  if (!usesHostedSupabase()) return null;
  if (path.startsWith('/api/juris/')) {
    return `${JURIS_API_BASE_URL}/${path.slice('/api/juris/'.length)}`;
  }
  if (path.startsWith('/api/qdrant/')) {
    return `${JURIS_QDRANT_BASE_URL}/${path.slice('/api/qdrant/'.length)}`;
  }
  return null;
}

export interface User {
  id: string;
  email: string | null;
  aud?: string;
  role?: string;
  is_super_admin?: boolean;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
  is_anonymous?: boolean;
  approval_status?: string;
  role_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AdminUserRow {
  id: string;
  email: string;
  role: number;
  is_anonymous: number;
  created_at: string;
  approval_status: string;
  role_id: string | null;
  role_name: string | null;
  full_name: string | null;
  law_school: string | null;
  subjects_count: number;
  digests_count: number;
  notes_count: number;
  documents_count: number;
  flashcards_count: number;
  tasks_count: number;
}

export interface Session {
  access_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
  user: User;
}

export interface PostgrestError {
  message: string;
  code: string;
}

type SubscriptionCallback = (event: string, session: Session | null) => void;

let currentSession: Session | null = null;
const authListeners = new Set<SubscriptionCallback>();

function toUser(value: any): User {
  const appMetadata = (value?.app_metadata || {}) as Record<string, unknown>;
  const userMetadata = (value?.user_metadata || {}) as Record<string, unknown>;
  // Prefer explicit is_super_admin (session/profile), then GoTrue app_metadata, then role.
  const isAdmin =
    value?.is_super_admin === true ||
    appMetadata.is_super_admin === true ||
    value?.role === 'super_admin';
  return {
    id: value.id,
    email: value.email ?? ((userMetadata.email as string) || null),
    aud: value.aud,
    role: isAdmin ? 'super_admin' : 'authenticated',
    is_super_admin: isAdmin,
    app_metadata: appMetadata,
    user_metadata: userMetadata,
    is_anonymous: appMetadata.is_anonymous === true,
    approval_status: (userMetadata.approval_status as string) || 'approved',
    role_id: (appMetadata.role_id as string) || (value.role_id as string) || null,
    created_at: value.created_at,
    updated_at: (value.updated_at as string) || value.created_at,
  };
}

function toSession(value: SupabaseSession | null): Session | null {
  if (!value?.access_token || !value.user) return null;
  return {
    access_token: value.access_token,
    token_type: value.token_type || 'bearer',
    expires_in: Number(value.expires_in || 0),
    expires_at: Number(value.expires_at || Math.floor(Date.now() / 1000) + 3600),
    user: toUser(value.user),
  };
}

function emitAuthEvent(event: string, session: Session | null) {
  for (const listener of authListeners) {
    try {
      listener(event, session);
    } catch (err) {
      console.error('[db] auth listener error', err);
    }
  }
}

void client.auth.getSession().then(({ data }) => {
  currentSession = toSession(data.session);
});

client.auth.onAuthStateChange((event, session) => {
  const previousSession = currentSession;
  currentSession = toSession(session);
  const sameUser =
    !!currentSession && !!previousSession && currentSession.user.id === previousSession.user.id;
  const sessionOnlyEvent =
    sameUser &&
    (event === 'SIGNED_IN' ||
      event === 'INITIAL_SESSION' ||
      event === 'USER_UPDATED' ||
      event === 'TOKEN_REFRESHED');
  const mapped = sessionOnlyEvent
    ? 'TOKEN_REFRESHED'
    : event === 'SIGNED_IN' ? 'SIGNED_IN' :
    event === 'SIGNED_OUT' ? 'SIGNED_OUT' :
    event === 'USER_UPDATED' ? 'USER_UPDATED' :
    event === 'INITIAL_SESSION' ? 'INITIAL_SESSION' :
    'TOKEN_REFRESHED';
  emitAuthEvent(mapped, currentSession);
});

function serializeError(err: any): PostgrestError {
  return {
    message: err?.message || 'Request failed',
    code: String(err?.code || err?.status || '999'),
  };
}

function toError(err: any): PostgrestError | null {
  if (!err) return null;
  if (err.code === 'PGRST116') return { message: err.message || 'No rows found', code: 'PGRST116' };
  return serializeError(err);
}

function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  return !!err && typeof err === 'object' && 'message' in err && String((err as Error).message).toLowerCase().includes('failed to fetch');
}

function normalizeEmail(email: string): string {
  const value = String(email || '').trim();
  if (!value || value.includes('@')) return value.toLowerCase();
  return `${value.toLowerCase()}@lexstudious.local`;
}

export async function request(path: string, init: RequestInit = {}): Promise<{ res: Response; body: any }> {
  if (path.startsWith('/api/system/version')) {
    return {
      res: jsonResponse({ version: CLIENT_VERSION, apiVersion: '1', minimumClientVersion: CLIENT_VERSION, maintenanceMode: false }),
      body: { version: CLIENT_VERSION, apiVersion: '1', minimumClientVersion: CLIENT_VERSION, maintenanceMode: false },
    };
  }
  if (path.startsWith('/api/auth/activation')) {
    const body = { data: { activated: true, mode: 'hosted', expired: false, version: CLIENT_VERSION } };
    return { res: jsonResponse(body), body };
  }
  if (path.startsWith('/api/auth/unlock')) {
    const body = { data: { activated: true, mode: 'hosted' } };
    return { res: jsonResponse(body), body };
  }
  const directJurisUrl = jurisDirectUrl(path);
  const url = directJurisUrl ?? resolveUrl(path);
  const headers = new Headers(init.headers);
  if (!directJurisUrl && path.startsWith('/api/') && !headers.has('Authorization')) {
    try {
      const { data } = await auth.getSession();
      if (data.session?.access_token) {
        headers.set('Authorization', `Bearer ${data.session.access_token}`);
      }
    } catch {
      /* requests without a session are rejected by the server */
    }
  }
  const res = await fetch(url, { ...init, headers });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON response */
  }
  return { res, body };
}

function localResultForRows(rows: any[], wantsSingle: boolean, wantsMaybeSingle: boolean): { data: any; error: PostgrestError | null } {
  if (wantsSingle) {
    if (rows.length === 0) {
      return wantsMaybeSingle
        ? { data: null, error: null }
        : { data: null, error: { message: 'No rows found', code: 'PGRST116' } };
    }
    return { data: rows[0], error: null };
  }
  return { data: rows, error: null };
}

function currentUserId(): string | null {
  return currentSession?.user?.id ?? null;
}

function buildTablePath(table: string, filters: OfflineFilter[] = []): string {
  const params = new URLSearchParams();
  for (const filter of filters) {
    if (filter.type === 'or') {
      params.append('or', `${filter.column}:${(filter as any).op || 'eq'}:${filter.value}`);
    } else {
      params.append(`${filter.type}_${filter.column}`, filter.value);
    }
  }
  const query = params.toString();
  return `/api/${table}${query ? `?${query}` : ''}`;
}

function sanitizePayload(payload: any): any {
  if (Array.isArray(payload)) return payload.map((item) => sanitizePayload(item));
  if (!payload || typeof payload !== 'object') return payload;
  const { sync_status: _syncStatus, ...rest } = payload;
  return rest;
}

type QueryResult = { data: any; error: PostgrestError | null; count?: number };

async function remoteSelect(
  table: string,
  columns: string,
  filters: OfflineFilter[],
  orSpecs: string[],
  options: { orderColumn?: string; orderAscending?: boolean; limitValue?: number; wantCount?: boolean; headOnly?: boolean; wantsSingle?: boolean; wantsMaybeSingle?: boolean }
): Promise<QueryResult> {
  let query: any = client.from(table).select(columns, { count: options.wantCount ? 'exact' : undefined, head: options.headOnly });
  for (const filter of filters) {
    if (filter.type === 'is') query = query.is(filter.column, 'null');
    else if (filter.type === 'eq') query = query.eq(filter.column, filter.value);
    else if (filter.type === 'in') query = query.in(filter.column, String(filter.value).split(','));
    else if (filter.type === 'ilike') query = query.ilike(filter.column, filter.value);
  }
  for (const spec of orSpecs) query = query.or(spec);
  if (options.orderColumn) query = query.order(options.orderColumn, { ascending: options.orderAscending !== false });
  if (options.limitValue !== undefined) query = query.limit(options.limitValue);
  if (options.wantsSingle) query = query.single();
  else if (options.wantsMaybeSingle) query = query.maybeSingle();
  const { data, error, count } = await query;
  if (error) {
    if (options.wantsMaybeSingle && error.code === 'PGRST116') return { data: null, error: null };
    return { data: null, error: toError(error) };
  }
  return { data: data ?? null, error: null, count: count ?? undefined };
}

async function remoteMutation(
  table: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  payload: any,
  filters: OfflineFilter[],
  columns: string,
  wantsSelect: boolean,
  wantsSingle: boolean
): Promise<QueryResult> {
  let query: any = client.from(table);
  if (method === 'POST') query = query.insert(sanitizePayload(payload));
  else if (method === 'PATCH') query = query.update(sanitizePayload(payload));
  else query = query.delete();
  for (const filter of filters) {
    if (filter.type === 'is') query = query.is(filter.column, 'null');
    else if (filter.type === 'eq') query = query.eq(filter.column, filter.value);
    else if (filter.type === 'in') query = query.in(filter.column, String(filter.value).split(','));
    else if (filter.type === 'ilike') query = query.ilike(filter.column, filter.value);
  }
  if (wantsSelect) query = query.select(columns || '*');
  if (wantsSingle) query = query.single();
  const { data, error } = await query;
  if (error) return { data: null, error: toError(error) };
  return { data: data ?? null, error: null };
}

export async function syncPendingUploads(): Promise<{ synced: number; failed: number }> {
  let synced = 0;
  let failed = 0;
  const userId = currentUserId();
  if (!userId) return { synced: 0, failed: 0 };
  const pending = await listPendingUploads(userId);

  for (const entry of pending) {
    const cached = await getCachedFile(entry.bucket, entry.path);
    if (!cached) {
      failed += 1;
      await updatePendingUpload(entry, { status: 'failed', attempts: entry.attempts + 1, lastError: 'Cached file not found' });
      continue;
    }
    try {
      const file = new File([cached.blob], entry.fileName, { type: (cached.blob as Blob).type || entry.mimeType || 'application/octet-stream' });
      const { error } = await storage.from(entry.bucket).upload(entry.path, file, { upsert: true });
      if (error) {
        failed += 1;
        await updatePendingUpload(entry, { status: 'failed', attempts: entry.attempts + 1, lastError: error.message });
        continue;
      }
      await removePendingUpload(entry);
      synced += 1;
    } catch (err: any) {
      failed += 1;
      await updatePendingUpload(entry, { status: 'failed', attempts: entry.attempts + 1, lastError: serializeError(err).message });
      break;
    }
  }

  return { synced, failed };
}

let syncInFlight: Promise<{ synced: number; failed: number }> | null = null;

export async function syncPendingMutations(): Promise<{ synced: number; failed: number }> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    let synced = 0;
    let failed = 0;
    const userId = currentUserId();
    if (!userId) return { synced: 0, failed: 0 };
    await syncPendingUploads();
    const pending = await getOutboxEntries('pending');
    const failedEntries = (await getOutboxEntries('failed')).filter((entry) => (entry.attempts || 0) < 5);
    const queue = [...pending, ...failedEntries];

    for (const entry of queue) {
      if (entry.userId && entry.userId !== userId) continue;
      const syncing = await updateOutboxEntry(entry, { status: 'syncing', lastError: undefined });
      try {
        if (entry.operation === 'update' && entry.baseUpdatedAt) {
          const check = await remoteSelect(entry.table, '*', entry.filters, [], {});
          if (!check.error && Array.isArray(check.data)) {
            const localRows = await queryLocalRows(entry.table, entry.filters);
            let conflicted = false;
            for (const remote of check.data) {
              const local = localRows.find((row) => row.id === remote.id);
              if (!local) continue;
              const kind = detectConflict(local as any, remote, entry.baseUpdatedAt);
              if (kind) {
                await recordConflict({
                  table: entry.table,
                  recordId: remote.id,
                  kind,
                  localRecord: local as any,
                  remoteRecord: remote,
                  baseUpdatedAt: entry.baseUpdatedAt,
                  localUpdatedAt: (local as any).updated_at,
                  remoteUpdatedAt: remote.updated_at,
                  userId: entry.userId || userId,
                });
                await updateOutboxEntry(syncing, {
                  status: 'conflicted',
                  attempts: entry.attempts + 1,
                  lastError: 'Remote record changed after the offline edit',
                });
                conflicted = true;
                break;
              }
            }
            if (conflicted) {
              if (Array.isArray(check.data) && check.data.length > 0) await markSyncedRows(entry.table, check.data);
              await removeOutboxEntry(syncing);
              continue;
            }
          }
        }

        const result = await remoteMutation(entry.table, entry.method as 'POST' | 'PATCH' | 'DELETE', entry.payload, entry.filters, '*', false, false);
        if (result.error) {
          failed += 1;
          await updateOutboxEntry(syncing, {
            status: 'failed',
            attempts: entry.attempts + 1,
            lastError: result.error.message,
          });
          continue;
        }
        await removeOutboxEntry(syncing);
        synced += 1;
        if (entry.table === 'subjects') invalidateSubjectsCache();
      } catch (err: any) {
        failed += 1;
        await updateOutboxEntry(syncing, {
          status: 'failed',
          attempts: entry.attempts + 1,
          lastError: serializeError(err).message,
        });
        break;
      }
    }

    return { synced, failed };
  })().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

class TableQuery<T = any> {
  private method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET';
  private bodyPayload: unknown = null;
  private wantsSingle = false;
  private wantsMaybeSingle = false;
  private wantsSelect = false;
  private wantCount = false;
  private headOnly = false;
  private selectColumns = '*';
  private filters: Filter[] = [];
  private orSpecs: string[] = [];
  private orderColumn?: string;
  private orderAscending = true;
  private limitValue?: number;

  constructor(private table: string) {}

  select(columns: string | null = '*', options: { count?: string; head?: boolean } = {}): this {
    this.wantsSelect = true;
    if (options?.count === 'exact') this.wantCount = true;
    if (options?.head) this.headOnly = true;
    this.selectColumns = columns && columns !== '*,' ? columns : '*';
    return this;
  }

  eq(column: string, value: string | number | boolean | null | undefined): this {
    if (value === null || value === undefined) this.filters.push({ type: 'is', column, value: 'null' } as any);
    else this.filters.push({ type: 'eq', column, value: String(value) });
    return this;
  }

  in(column: string, values: (string | number)[]): this {
    this.filters.push({ type: 'in', column, value: values.map(String).join(',') });
    return this;
  }

  ilike(column: string, pattern: string): this {
    this.filters.push({ type: 'ilike', column, value: pattern });
    return this;
  }

  or(spec: string): this {
    this.orSpecs.push(String(spec));
    for (const clause of String(spec).split(',')) {
      const first = clause.indexOf('.');
      const second = clause.indexOf('.', first + 1);
      if (first > 0 && second > first) {
        this.filters.push({ type: 'or', column: clause.slice(0, first), op: clause.slice(first + 1, second), value: clause.slice(second + 1) });
      }
    }
    return this;
  }

  order(column: string, options: { ascending?: boolean } = {}): this {
    this.orderColumn = column;
    this.orderAscending = options?.ascending !== false;
    return this;
  }

  limit(n: number): this {
    this.limitValue = n;
    return this;
  }

  single(): this {
    this.wantsSingle = true;
    return this;
  }

  maybeSingle(): PromiseLike<{ data: T | null; error: PostgrestError | null }> {
    this.wantsMaybeSingle = true;
    return this.execute() as any;
  }

  insert(payload: any): this {
    this.method = 'POST';
    this.bodyPayload = payload;
    return this;
  }

  update(payload: any): this {
    this.method = 'PATCH';
    this.bodyPayload = payload;
    return this;
  }

  delete(): this {
    this.method = 'DELETE';
    return this;
  }

  private writeResult(rows: any[]): QueryResult {
    if (this.wantsSelect) return { data: this.wantsSingle ? rows[0] ?? null : rows, error: null };
    if (this.wantCount) return { data: null, error: null, count: rows.length };
    return { data: null, error: null };
  }

  private async execute(): Promise<QueryResult> {
    const isLocal = isLocalTable(this.table);
    try {
      if (this.method === 'GET') {
        const result = await remoteSelect(this.table, this.selectColumns, this.filters, this.orSpecs, {
          orderColumn: this.orderColumn,
          orderAscending: this.orderAscending,
          limitValue: this.limitValue,
          wantCount: this.wantCount,
          headOnly: this.headOnly,
          wantsSingle: this.wantsSingle,
          wantsMaybeSingle: this.wantsMaybeSingle,
        });
        if (result.error && !isNetworkError(result.error)) return result;
        if (result.error && (!isLocal || !isNetworkError(result.error))) return result;
        if (result.error && isLocal && isNetworkError(result.error)) {
          const localRows = await queryLocalRows(this.table, this.filters, this.orderColumn, this.orderAscending, this.limitValue);
          if (this.headOnly) return { data: null, error: null, count: localRows.length };
          if (this.wantCount) return { data: localRows, error: null, count: localRows.length };
          return localResultForRows(localRows, this.wantsSingle, this.wantsMaybeSingle);
        }
        let rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
        if (rows.length > 0 && isLocal) await cacheRows(this.table, rows);
        if (isLocal) {
          const localRows = await queryLocalRows(this.table, this.filters, this.orderColumn, this.orderAscending, this.limitValue);
          if (localRows.some((row) => row.sync_status === 'pending')) {
            if (this.wantCount) return { data: localRows, error: null, count: localRows.length };
            return localResultForRows(localRows, this.wantsSingle, this.wantsMaybeSingle);
          }
        }
        if (this.headOnly) return { data: null, error: null, count: result.count ?? rows.length };
        if (this.wantCount) return { data: rows, error: null, count: result.count ?? rows.length };
        return { data: this.wantsSingle ? rows[0] ?? null : rows, error: null };
      }

      const result = await remoteMutation(this.table, this.method, this.bodyPayload, this.filters, this.selectColumns, this.wantsSelect, this.wantsSingle);
      if (result.error) {
        if (!isLocal || !isNetworkError(result.error)) return { data: null, error: result.error };
        if (this.method === 'POST') {
          const optimisticRows = await applyLocalInsert(this.table, this.bodyPayload as any, currentUserId());
          await enqueueOutbox({
            table: this.table as any,
            operation: 'insert',
            method: 'POST',
            path: buildTablePath(this.table, this.filters),
            payload: this.bodyPayload,
            filters: [],
            userId: currentUserId(),
          });
          return this.writeResult(optimisticRows);
        }
        if (this.method === 'PATCH') {
          const beforeRows = await queryLocalRows(this.table, this.filters);
          const updatedAts = beforeRows.map((row) => row.updated_at).filter(Boolean).sort();
          const optimisticRows = await applyLocalUpdate(this.table, (this.bodyPayload || {}) as Record<string, any>, this.filters, currentUserId());
          await enqueueOutbox({
            table: this.table as any,
            operation: 'update',
            method: 'PATCH',
            path: buildTablePath(this.table, this.filters),
            payload: this.bodyPayload,
            filters: this.filters,
            userId: currentUserId(),
            baseUpdatedAt: updatedAts[updatedAts.length - 1],
          });
          return this.writeResult(optimisticRows);
        }
        const deletedRows = await applyLocalDelete(this.table, this.filters);
        await enqueueOutbox({
          table: this.table as any,
          operation: 'delete',
          method: 'DELETE',
          path: buildTablePath(this.table, this.filters),
          filters: this.filters,
          userId: currentUserId(),
        });
        return this.writeResult(deletedRows);
      }
      const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
      if (isLocal) {
        if (this.method === 'DELETE') await applyLocalDelete(this.table, this.filters);
        else if (rows.length > 0) await cacheRows(this.table, rows);
      }
      return this.writeResult(rows);
    } catch (err: any) {
      return { data: null, error: serializeError(err) };
    }
  }

  private _promise: Promise<QueryResult> | null = null;

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: (value: QueryResult) => TResult1 | PromiseLike<TResult1>,
    onrejected?: (reason: unknown) => TResult2 | PromiseLike<TResult2>
  ) {
    if (!this._promise) this._promise = this.execute();
    return this._promise.then(onfulfilled as any, onrejected as any);
  }
}

type Filter = OfflineFilter;

const auth = {
  async getSession(): Promise<{ data: { session: Session | null }; error: null }> {
    const { data, error } = await client.auth.getSession();
    if (!error) currentSession = toSession(data.session);
    return { data: { session: currentSession }, error: null };
  },

  async getUser(): Promise<{ data: { user: User | null }; error: null }> {
    const { data } = await auth.getSession();
    return { data: { user: data.session?.user ?? null }, error: null };
  },

  async signInWithPassword({ email, password }: { email: string; password: string }) {
    try {
      const { data, error } = await client.auth.signInWithPassword({ email: normalizeEmail(email), password });
      if (error || !data.session) {
        return { data: { user: null, session: null }, error: error ? toError(error) : { message: 'Sign in failed', code: '400' } };
      }
      const session = toSession(data.session);
      const { data: profile } = await client.from('profiles').select('approval_status').eq('id', data.session.user.id).maybeSingle();
      if (profile?.approval_status && profile.approval_status !== 'approved') {
        await client.auth.signOut();
        return { data: { user: null, session: null }, error: { message: 'Your account is pending approval', code: '403' } };
      }
      currentSession = session;
      return { data: { user: session?.user ?? null, session }, error: null };
    } catch (err) {
      if (isNetworkError(err)) {
        return { data: { user: null, session: null }, error: { message: 'Unable to reach the server. Please check your connection.', code: 'OFFLINE' } };
      }
      return { data: { user: null, session: null }, error: serializeError(err) };
    }
  },

  async signUp({ email, password, options }: { email: string; password: string; options?: { data?: Record<string, unknown> } }) {
    try {
      const meta = options?.data || {};
      const { error } = await client.auth.signUp({
        email: normalizeEmail(email),
        password,
        options: { data: { username: email, full_name: meta.full_name, law_school: meta.law_school } },
      });
      if (error) return { data: { user: null, session: null }, error: toError(error) };
      await client.auth.signOut();
      return {
        data: { user: null, session: null, pending: true, message: 'Registration submitted for approval' },
        error: null,
      };
    } catch (err) {
      return { data: { user: null, session: null }, error: serializeError(err) };
    }
  },

  async signOut() {
    try {
      await client.auth.signOut();
      await clearLocalData();
    } catch {
      /* local sign-out is enough */
    }
    currentSession = null;
    emitAuthEvent('SIGNED_OUT', null);
    return { error: null };
  },

  async updateAccount({ username, password }: { username?: string; password?: string }) {
    try {
      const attributes: Record<string, string> = {};
      if (username) attributes.email = normalizeEmail(username);
      if (password) attributes.password = password;
      if (Object.keys(attributes).length === 0) return { data: null, error: null };
      const { data, error } = await client.auth.updateUser(attributes);
      if (error) return { data: null, error: toError(error) };
      currentSession = currentSession ? { ...currentSession, user: toUser(data.user) } : null;
      return { data: { user: currentSession?.user ?? null }, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async listUsers(): Promise<{ data: AdminUserRow[] | null; error: PostgrestError | null }> {
    const { data, error } = await client.rpc('admin_list_users');
    return { data: (data as AdminUserRow[]) ?? null, error: toError(error) };
  },

  async setUserRole(userId: string, role: number) {
    const { data, error } = await client.rpc('admin_update_user', { p_user_id: userId, p_role: role });
    return { data, error: toError(error) };
  },

  async deleteUser(userId: string) {
    const { data, error } = await client.rpc('admin_delete_user', { p_user_id: userId });
    return { data, error: toError(error) };
  },

  async createUserAdmin(payload: any) {
    const { data, error } = await client.rpc('admin_create_user', {
      p_username: payload.username,
      p_password: payload.password,
      p_full_name: payload.full_name ?? null,
      p_role_id: payload.role_id ?? null,
    });
    return { data, error: toError(error) };
  },

  async approveUser(userId: string, status: string) {
    const { data, error } = await client.rpc('admin_update_user', { p_user_id: userId, p_approval_status: status });
    return { data, error: toError(error) };
  },

  async assignRole(userId: string, roleId: string | null) {
    const { data, error } = await client.rpc('admin_update_user', { p_user_id: userId, p_role_id: roleId });
    return { data, error: toError(error) };
  },

  async listRoles() {
    const { data, error } = await client.from('roles').select('id,name,description,is_system,modules').order('name');
    return { data, error: toError(error) };
  },

  async createRole(payload: any) {
    const { data, error } = await client.from('roles').insert(payload).select().single();
    return { data, error: toError(error) };
  },

  async updateRole(id: string, payload: any) {
    const { data, error } = await client.from('roles').update(payload).eq('id', id).select().single();
    return { data, error: toError(error) };
  },

  async deleteRole(id: string) {
    const { data, error } = await client.from('roles').delete().eq('id', id);
    return { data, error: toError(error) };
  },

  async getPermissions() {
    const { data, error } = await client.rpc('get_user_permissions');
    return { data, error: toError(error) };
  },

  onAuthStateChange(callback: SubscriptionCallback) {
    authListeners.add(callback);
    Promise.resolve().then(() => callback('INITIAL_SESSION', currentSession));
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            authListeners.delete(callback);
          },
        },
      },
    };
  },

  async fetchProfile(userId: string): Promise<Record<string, any> | null> {
    let { data } = await db.from('profiles').select('*').eq('id', userId).single();
    if (data) return data;
    const email = currentSession?.user?.email ?? '';
    const fallbackName = (currentSession?.user?.user_metadata?.full_name as string) || email.split('@')[0] || 'Law Student';
    ({ data } = await db.from('profiles').insert({ id: userId, full_name: fallbackName, email }).select().single());
    return data ?? null;
  },
};

const storage = {
  from(bucket: string) {
    return {
      async upload(path: string, fileBody: File | Blob, options: { upsert?: boolean } = {}) {
        try {
          const { data, error } = await client.storage.from(bucket).upload(path, fileBody, {
            upsert: !!options.upsert,
            contentType: (fileBody as Blob).type || 'application/octet-stream',
          });
          if (error) {
            if (isNetworkError(error)) {
              await cacheFile(bucket, path, fileBody as Blob, currentUserId());
              await enqueuePendingUpload({
                bucket,
                path,
                fileName: fileBody instanceof File ? fileBody.name : path.split('/').pop() || 'file',
                mimeType: (fileBody as Blob).type || 'application/octet-stream',
                size: (fileBody as Blob).size,
                userId: currentUserId(),
              });
              return { data: { path, fullPath: `${bucket}/${path}`, id: path, offline: true }, error: null };
            }
            return { data: null, error: { message: error.message } };
          }
          await cacheFile(bucket, path, fileBody as Blob, currentUserId());
          return { data: { path: data?.path ?? path, fullPath: `${bucket}/${path}`, id: data?.path ?? path }, error: null };
        } catch (err: any) {
          if (isNetworkError(err)) {
            await cacheFile(bucket, path, fileBody as Blob, currentUserId());
            await enqueuePendingUpload({
              bucket,
              path,
              fileName: fileBody instanceof File ? fileBody.name : path.split('/').pop() || 'file',
              mimeType: (fileBody as Blob).type || 'application/octet-stream',
              size: (fileBody as Blob).size,
              userId: currentUserId(),
            });
            return { data: { path, fullPath: `${bucket}/${path}`, id: path, offline: true }, error: null };
          }
          return { data: null, error: { message: err.message || 'Upload failed' } };
        }
      },

      async download(path: string) {
        const cleanPath = path.replace(/^\/+/, '');
        try {
          const { data, error } = await client.storage.from(bucket).download(cleanPath);
          if (error || !data) {
            const cached = await getCachedFile(bucket, cleanPath);
            if (cached) return { data: cached.blob, error: null };
            return { data: null, error: { message: error?.message || 'Download failed', code: '999' } };
          }
          await cacheFile(bucket, cleanPath, data, currentUserId());
          return { data, error: null };
        } catch (err: any) {
          if (isNetworkError(err)) {
            const cached = await getCachedFile(bucket, cleanPath);
            if (cached) return { data: cached.blob, error: null };
          }
          return { data: null, error: { message: err.message || 'Download failed', code: '999' } };
        }
      },

      async remove(paths: string[]) {
        try {
          const clean = paths.map((p) => p.replace(/^\/+/, ''));
          const { error } = await client.storage.from(bucket).remove(clean);
          if (error) return { data: {}, error: { message: error.message } };
          await Promise.all(paths.map((p) => deleteCachedFile(bucket, p)));
          return { data: {}, error: null };
        } catch (err: any) {
          if (isNetworkError(err)) {
            await Promise.all(paths.map((p) => deleteCachedFile(bucket, p)));
            return { data: {}, error: null };
          }
          return { data: {}, error: { message: err.message, code: '999' } };
        }
      },
    };
  },
};

function ocrResponse(text: string) {
  return { ParsedResults: [{ ParsedText: text, ErrorMessage: null }], IsErroredOnProcessing: false };
}

function ocrError(message: string) {
  return { ParsedResults: [{ ParsedText: '', ErrorMessage: message }], IsErroredOnProcessing: true };
}

async function blobFromOcrParams(params: any): Promise<Blob> {
  if (params?.base64Image) {
    const raw = String(params.base64Image).replace(/^data:[^;]+;base64,/, '');
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: params.mimeType || 'image/png' });
  }
  if (params?.imageUrl) {
    const res = await fetch(String(params.imageUrl));
    if (!res.ok) throw new Error(`Unable to fetch image (${res.status})`);
    return await res.blob();
  }
  throw new Error('No image provided');
}

function cleanExtractedText(text: string): string {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/\f/g, '\n')
    .replace(/\u00a0/g, ' ')
    // Drop page footers/headers injected by the PDF renderer (e.g. "-- 3 of 7 --", "Page 3").
    .replace(/^\s*[-–—]+\s*\d+\s*(?:\/|of)\s*\d+\s*[-–—]+\s*$/gim, '')
    .replace(/^\s*Page\s+\d+(?:\s*(?:\/|of)\s*\d+)?\s*$/gim, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

function normalizeDate(value?: string | null): string {
  const s = String(value || '').trim();
  if (!s) return '';
  let m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()];
    if (mo) return `${m[3]}-${mo}-${m[2].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (mo) return `${m[3]}-${mo}-${m[1].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return '';
  const y = parsed.getFullYear();
  const mo = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Required "II." prefix core (outlined digests). */
const HEADING_PREFIX_CORE = '(?:[IVXLC]+[\\).]\\s*)';
/** Optional variant — also matches bare "FACTS:" headings. */
const HEADING_PREFIX_OPT = `(?:${HEADING_PREFIX_CORE})?`;

/**
 * Matches a section heading at line start. The label must be followed by a
 * colon/dash/slash or end-of-line, so a wrapped word like "\ndisposition (whether..."
 * is never mistaken for the "VII. Disposition" heading.
 *
 * `prefixMode: 'required'` anchors to outlined headings (II., IV., ...) and avoids
 * latching onto an incidental body line that happens to start with a label word.
 */
function headingRe(labels: string[], prefixMode: 'required' | 'optional' = 'optional'): RegExp {
  const labelRe = labels.map(escapeRegExp).join('|');
  const prefix = prefixMode === 'required' ? HEADING_PREFIX_CORE : HEADING_PREFIX_OPT;
  return new RegExp(`^\\s*${prefix}(?:${labelRe})(?:\\s*[:\\-/]\\s*|\\s*\\n)`, 'gim');
}

function extractNamedSection(text: string, labels: string[], stopLabels: string[]): string {
  // Prefer an outlined (roman-prefixed) heading; fall back to a bare label.
  let start = headingRe(labels, 'required').exec(text);
  if (!start) start = headingRe(labels, 'optional').exec(text);
  if (!start) return '';
  const bodyStart = start.index + start[0].length;
  let bodyEnd = text.length;
  if (stopLabels.length > 0) {
    const stop = headingRe(stopLabels, 'optional');
    stop.lastIndex = bodyStart;
    const stopMatch = stop.exec(text);
    if (stopMatch) bodyEnd = stopMatch.index;
  }
  return cleanExtractedText(text.slice(bodyStart, bodyEnd));
}

/** Reads a "Label: value" bullet, joining lines wrapped by the PDF renderer. */
function extractBulletValue(text: string, labels: string[]): string {
  const labelRe = labels.map(escapeRegExp).join('|');
  const re = new RegExp(
    `(?:^|\\n)\\s*(?:[•●▪‣⁃*]\\s*)?(?:${labelRe})\\s*[:\\-]\\s*([\\s\\S]*?)(?=\\n\\s*(?:[•●▪‣⁃*]|[IVXLC]+\\.|\\d+\\.)|\\n?\\s*$)`,
    'i'
  );
  const m = text.match(re);
  return cleanExtractedText(m?.[1] || '').replace(/\s+/g, ' ').trim();
}

const NON_NAME_WORDS = /^(supreme|court|the|division|en banc|sitting|associate|chief justice|first|second|third|fourth|fifth)/i;

function extractPonente(text: string): string {
  const base = "([A-Z][A-Za-zÀ-ÿ.'\\-]*(?:\\s+[A-Z][A-Za-zÀ-ÿ.'\\-]*)*(?:,\\s*(?:Jr|Sr|II|III)\\.?)?)";
  const suffix = "(\\s*,\\s*J\\.?)?";
  const candidates = [
    new RegExp(`\\bDecided by\\s+${base}${suffix}`, 'i'),
    new RegExp(`\\bPonente\\s*:?\\s*${base}${suffix}`, 'i'),
    new RegExp(`\\b${base}\\s*,\\s*J\\.?`, 'i'),
  ];
  for (const re of candidates) {
    const m = text.match(re);
    if (!m?.[1]) continue;
    const name = cleanExtractedText(m[1]).replace(/\s+/g, ' ');
    if (!name || NON_NAME_WORDS.test(name)) continue;
    const tail = cleanExtractedText(m[2] || '').replace(/\s+/g, ' ');
    return `${name}${tail}`.replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim();
  }
  return '';
}

const ROLE_SUFFIX = /,?\s*(Petitioners?|Respondents?|Plaintiffs?|Defendants?|Appellants?|Appellees?)\s*,?\s*$/i;

function stripPartyRole(value: string): string {
  return cleanExtractedText(value)
    .replace(/\s+/g, ' ')
    .replace(ROLE_SUFFIX, '')
    .replace(/[,:;\-]+$/, '')
    .trim();
}

function splitIssues(text: string): Array<{ issue_text: string; ruling_text: string; sort_order: number }> {
  const cleaned = cleanExtractedText(text);
  if (!cleaned) return [];
  const parts = cleaned
    .split(/\n(?=(?:\d+[\).]|[IVX]+[\).]|Issue\s*\d+[:\).]|Whether\s))/i)
    .map((p) => p.replace(/^(?:\d+[\).]|[IVX]+[\).]|Issue\s*\d+[:\).])\s*/i, '').trim())
    .filter(Boolean);
  const items = (parts.length > 0 ? parts : [cleaned]).slice(0, 12);
  return items.map((issue, idx) => ({ issue_text: issue, ruling_text: '', sort_order: idx + 1 }));
}

function splitNumberedItems(text: string): string[] {
  const cleaned = cleanExtractedText(text);
  if (!cleaned) return [];
  return cleaned
    .split(/\n(?=(?:\d+[\).]|[IVX]+[\).]|[A-Z]\.))/)
    .map((p) => p.replace(/^(?:\d+[\).]|[IVX]+[\).]|[A-Z]\.)\s*/, '').trim())
    .filter(Boolean);
}

function extractDigestFields(text: string) {
  const cleaned = cleanExtractedText(text);
  const top = cleaned.slice(0, 4000);
  const lines = top.split('\n').map((l) => l.trim()).filter(Boolean);

  const grMatch = cleaned.match(/\bG\.?\s*R\.?\s*Nos?\.?\s*([0-9A-Z,\-\s&]+?)(?=\n|,\s*(?:January|February|March|April|May|June|July|August|September|October|November|December)|\s{2,}|$)/i)
    || cleaned.match(/\bG\.?\s*R\.?\s*No\.?\s*([A-Z]?\-?\d[\d\-]*)/i);
  const dateMatch = cleaned.match(/\b(?:Promulgated|Decided|Dated)?\s*:?\s*((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4})/i)
    || cleaned.match(/\b(\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})/i);

  const titleBullet = extractBulletValue(cleaned, ['Complete Case Title', 'Case Title']);
  const caseTitleLine = titleBullet
    || lines.find((l) => /\bvs?\.?\b/i.test(l) && l.length < 220)
    || lines.find((l) => /^[A-Z0-9 ,.'\-()]+$/.test(l) && /\bvs?\.?\b/i.test(l))
    || '';
  const caseTitle = cleanExtractedText(caseTitleLine)
    .replace(/^G\.?\s*R\.?\s*Nos?\s*\.?\s*[0-9A-Z,\-\s&]*?\(/i, '')
    .replace(/\)+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const splitParties = caseTitle.split(/\s+(?:vs?\.?|versus)\s+/i);
  const petitioner = stripPartyRole(splitParties[0] || '');
  const respondent = stripPartyRole(splitParties.slice(1).join(' v. '));
  // Match seed-data style ("Oposa v. Factoran, Jr.") — no "Petitioners/Respondents" roles.
  const fullCaseTitle = petitioner && respondent ? `${petitioner} v. ${respondent}` : caseTitle;

  const grBullet = extractBulletValue(cleaned, ['G.R. Number', 'GR Number']);
  const grNumber = cleanExtractedText(
    grBullet.match(/\bG\.?\s*R\.?\s*Nos?\s*\.?\s*([0-9][0-9,\-]*)/i)?.[1] || grMatch?.[1] || ''
  ).replace(/\s+/g, ' ').replace(/[,\s]+$/, '');

  const dateBullet = extractBulletValue(cleaned, ['Date of Promulgation', 'Promulgation Date', 'Date of Decision', 'Decision Date', 'Date Promulgated']);
  const decisionDate = normalizeDate(dateBullet) || normalizeDate(dateMatch?.[1]);
  const ponente = extractPonente(cleaned);

  const facts = extractNamedSection(cleaned, ['FACTS OF THE CASE', 'FACTS', 'STATEMENT OF FACTS', 'ANTECEDENT FACTS', 'FACTUAL ANTECEDENTS'], ['ARGUMENTS / CONTENTIONS OF THE PARTIES', 'ARGUMENTS/CONTENTIONS OF THE PARTIES', 'ARGUMENTS', 'CONTENTIONS', 'ISSUES', 'ISSUE', 'RULING', 'HELD', 'DISCUSSION', 'DECISION', 'WHEREFORE', 'FALLO', 'DISPOSITION', 'DOCTRINE', 'RATIO DECIDENDI']);
  const argumentsContentions = extractNamedSection(cleaned, ['ARGUMENTS / CONTENTIONS OF THE PARTIES', 'ARGUMENTS/CONTENTIONS OF THE PARTIES', 'ARGUMENTS AND CONTENTIONS', 'ARGUMENTS', 'CONTENTIONS'], ['ISSUES', 'ISSUE', 'RULING', 'HELD', 'RATIO DECIDENDI', 'DECISION', 'WHEREFORE', 'DISPOSITION']);
  const issuesText = extractNamedSection(cleaned, ['ISSUES', 'ISSUE/S', 'ISSUE', 'STATEMENT OF ISSUES'], ['RULING', 'HELD', 'DISCUSSION', 'RATIO DECIDENDI', 'DOCTRINE', 'DISPOSITION', 'WHEREFORE', 'FALLO', 'DECISION']);
  const ruling = extractNamedSection(cleaned, ['RULING', 'HELD', 'COURT\'S RULING', 'OUR RULING', 'DISCUSSION'], ['RATIO DECIDENDI / LEGAL DOCTRINES', 'RATIO DECIDENDI', 'DISPOSITION', 'WHEREFORE', 'FALLO', 'SO ORDERED', 'DOCTRINE']);
  const doctrine = extractNamedSection(cleaned, ['DOCTRINE', 'LEGAL DOCTRINE'], ['FACTS', 'ISSUES', 'ISSUE', 'RULING', 'DISPOSITION', 'WHEREFORE', 'FALLO']);
  const ratio = extractNamedSection(cleaned, ['RATIO DECIDENDI / LEGAL DOCTRINES', 'RATIO DECIDENDI', 'RATIO'], ['DISPOSITION', 'WHEREFORE', 'FALLO', 'DOCTRINE']);
  const disposition = extractNamedSection(cleaned, ['DISPOSITION', 'WHEREFORE', 'FALLO'], ['RELATED NOTES', 'BAR EXAMINATION POINTERS', 'APPENDIX', 'ANNEX', 'AUTHORITIES']);
  const proceduralHistory = extractNamedSection(cleaned, ['PROCEDURAL HISTORY', 'PROCEDURAL ANTECEDENTS', 'ANTECEDENTS'], ['FACTS', 'ARGUMENTS', 'ISSUES', 'ISSUE', 'RULING', 'DISCUSSION', 'WHEREFORE', 'DISPOSITION']);

  const issues = splitIssues(issuesText);
  const rulingItems = splitNumberedItems(ruling);
  if (issues.length > 0 && ruling) {
    if (issues.length === 1) issues[0].ruling_text = ruling;
    else {
      issues.forEach((issue, idx) => {
        if (!issue.ruling_text) issue.ruling_text = rulingItems[idx] || (idx === 0 ? ruling : '');
      });
    }
  }

  const detectedTemplate = argumentsContentions || /I\.\s*Title and Citation/i.test(cleaned) || /VI\.\s*Ratio Decidendi/i.test(cleaned) ? 'law_student' : 'standard';
  // Never dump the whole document into "facts" for outlined digests — empty lets the user fill it in.
  const fallbackFacts = facts || (detectedTemplate === 'standard' ? cleanExtractedText(cleaned.slice(0, 8000)) : '');
  return {
    case_title: fullCaseTitle,
    petitioner,
    respondent,
    gr_number: grNumber,
    decision_date: decisionDate,
    ponente,
    area_of_law: cleanExtractedText(cleaned.match(/(?:AREA OF LAW|SUBJECT)\s*[:\-]\s*([^;]+)/i)?.[1] || ''),
    facts: fallbackFacts,
    procedural_history: proceduralHistory,
    arguments_contentions: argumentsContentions,
    ratio_decidendi: ratio || ruling,
    doctrine,
    disposition,
    issues,
    template_type: detectedTemplate,
  };
}

// pdf.js yields text items out of document order; regroup them by baseline (Y)
// so the extracted text keeps real line breaks — the section parser needs them.
function pageTextFromContent(content: any): string {
  const byY = new Map<number, Array<{ x: number; w: number; s: string }>>();
  for (const item of content?.items || []) {
    if (!item || typeof item.str !== 'string' || !item.str) continue;
    const t = item.transform || [1, 0, 0, 1, 0, 0];
    const y = Math.round(t[5] || 0);
    const entry = { x: t[4] || 0, w: item.width || 0, s: item.str };
    const bucket = byY.get(y);
    if (bucket) bucket.push(entry);
    else byY.set(y, [entry]);
  }
  const lines: string[] = [];
  for (const y of [...byY.keys()].sort((a, b) => b - a)) {
    const parts = (byY.get(y) || []).sort((a, b) => a.x - b.x);
    let line = '';
    let prevEnd: number | null = null;
    for (const part of parts) {
      if (prevEnd !== null && part.x - prevEnd > 1.5) line += ' ';
      line += part.s;
      prevEnd = part.x + part.w;
    }
    const trimmed = line.replace(/\s+/g, ' ').trim();
    if (trimmed) lines.push(trimmed);
  }
  return lines.join('\n');
}

async function extractPdfTextFromBuffer(arrayBuffer: ArrayBuffer): Promise<string> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // pdf.js spawns `new Worker(workerSrc, { type: "module" })`, but a separate
  // worker asset breaks across dev servers, static hosts and the offline PWA.
  // Importing the worker module registers `globalThis.pdfjsWorker` (the module
  // assigns it itself), which makes pdf.js run its worker loop on the main
  // thread instead — no worker URL, MIME type or cache involved.
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const doc = await pdfjs.getDocument({ data: arrayBuffer, isEvalSupported: false }).promise;
  try {
    const maxPages = Math.min(doc.numPages || 0, 40);
    const chunks: string[] = [];
    for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const pageText = pageTextFromContent(content);
      if (pageText) chunks.push(pageText);
      page.cleanup?.();
    }
    return chunks.join('\n\n');
  } finally {
    doc.destroy?.();
  }
}

const functions = {
  async invoke(name: string, options: { body?: unknown } = {}): Promise<{ data: any; error: any }> {
    const params = (options.body || {}) as any;
    try {
      if (name === 'ocr-parse-image') {
        const blob = await blobFromOcrParams(params);
        if (blob.type === 'application/pdf' || blob.size > 0) {
          const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
          if (String.fromCharCode(...head) === '%PDF-') {
            return { data: ocrError('Scanned PDF OCR is unavailable online. Please upload a PNG or JPG image.'), error: null };
          }
        }
        const languages = String(params.language || 'eng')
          .split('+')
          .map((item) => (item === 'fil' || item === 'tgl' ? 'eng' : item))
          .join('+');
        const { createWorker } = await import('tesseract.js');
        const worker = await createWorker(languages);
        try {
          const result = await worker.recognize(blob);
          return { data: ocrResponse(result.data.text || ''), error: null };
        } finally {
          await worker.terminate();
        }
      }
      if (name === 'extract-case-digest') {
        const path = String(params.path || '').replace(/^\/+/, '');
        const bucket = String(params.bucket || 'documents');
        const { data, error } = await client.storage.from(bucket).download(path);
        if (error || !data) return { data: null, error: { message: error?.message || 'File not found' } };

        const arrayBuffer = await data.arrayBuffer();
        let text = '';
        let parseError: string | null = null;
        try {
          text = await extractPdfTextFromBuffer(arrayBuffer.slice(0));
        } catch (err: any) {
          parseError = err?.message || 'PDF text extraction failed';
        }

        const cleaned = cleanExtractedText(text);
        if (!cleaned) {
          return {
            data: {
              text: '',
              fields: null,
              warning: parseError || 'No selectable text found. The PDF may be scanned/image-only; OCR is required.',
            },
            error: null,
          };
        }
        return { data: { text: cleaned, fields: extractDigestFields(cleaned) }, error: null };
      }
      return { data: null, error: { message: `Function ${name} is not available online` } };
    } catch (err: any) {
      return { data: null, error: { message: err.message || `Function ${name} failed` } };
    }
  },
};

export const db = {
  from(table: string) {
    return new TableQuery(table);
  },
  async rpc(name: string, args: Record<string, unknown> = {}) {
    try {
      const { data, error } = await client.rpc(name, args);
      if (error) return { data: null, error: toError(error) };
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: serializeError(err) };
    }
  },
};

type SubjectsResult = { data: any[] | null; error: PostgrestError | null };

let subjectsCache: { userId: string; rows: any[] } | null = null;
let subjectsInflight: Promise<SubjectsResult> | null = null;

/** Session-scoped subjects list. Replaces a network fetch on nearly every page. */
export async function fetchSubjects(userId: string): Promise<SubjectsResult> {
  if (!userId) return { data: null, error: { message: 'No user', code: 'NO_USER' } as PostgrestError };
  if (subjectsCache?.userId === userId) return { data: subjectsCache.rows, error: null };
  if (subjectsInflight) return subjectsInflight;
  subjectsInflight = (async () => {
    try {
      const { data, error } = await db
        .from('subjects')
        .select('*')
        .eq('user_id', userId)
        .order('subject_name');
      if (error) return { data: null, error };
      const rows = Array.isArray(data) ? data : [];
      subjectsCache = { userId, rows };
      return { data: rows, error: null };
    } finally {
      subjectsInflight = null;
    }
  })();
  return subjectsInflight;
}

export function invalidateSubjectsCache() {
  subjectsCache = null;
}

export const supabase = { auth, storage, functions, ...db };
export default supabase;
