/**
 * LexStudious own database client.
 *
 * Replaces @supabase/supabase-js with a thin client that speaks the same
 * fluent API (select/eq/in/ilike/order/limit/single/insert/update/delete,
 * .auth, .storage, .functions) but talks to the project's own backend
 * (Express + SQLite) via /api — see server/ and vite.config.ts proxy.
 *
 * The response contract ({ data, error } with error.code 'PGRST116' for
 * empty .single() results) matches PostgREST so all calling code keeps
 * working unchanged.
 */

const STORAGE_KEY = 'lexstudious.auth.session';
import {
  applyLocalDelete,
  applyLocalInsert,
  applyLocalUpdate,
  cacheFile,
  cacheRows,
  deleteCachedFile,
  detectConflict,
  enqueueOutbox,
  enqueuePendingUpload,
  getCachedFile,
  getOutboxEntries,
  isLocalTable,
  listPendingUploads,
  markSyncedRows,
  queryLocalRows,
  recordConflict,
  removeOutboxEntry,
  removePendingUpload,
  clearLocalData,
  updateOutboxEntry,
  updatePendingUpload,
  type OfflineFilter,
} from '@/offline/localDb';
import { version as packageVersion } from '../../package.json';

/**
 * Base URL for the own backend API. Defaults to the current origin (same-origin
 * deployment behind the reverse proxy) and can be overridden per environment via
 * VITE_API_BASE_URL (e.g. http://127.0.0.1:7777 for a remote backend).
 */
const defaultBase =
  typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null'
    ? window.location.origin
    : 'http://127.0.0.1:7777';

export const API_BASE_URL: string = (
  (import.meta.env?.VITE_API_BASE_URL as string | undefined) || defaultBase
).replace(/\/+$/, '');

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
  const base = API_BASE_URL.replace(/\/+$/, '');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

// ---------------------------------------------------------------------------
// Types (minimal equivalents of the @supabase/supabase-js surface used here)
// ---------------------------------------------------------------------------
export interface User {
  id: string;
  email: string | null;
  aud?: string;
  /** 'super_admin' | 'authenticated' | 'anonymous' */
  role?: string;
  is_super_admin?: boolean;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
  is_anonymous?: boolean;
  created_at?: string;
  updated_at?: string;
}

/** Directory row shape served by GET /api/auth/users (admin only). */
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

// ---------------------------------------------------------------------------
// Session persistence + auth events
// ---------------------------------------------------------------------------
let currentSession: Session | null = loadStoredSession();
const authListeners = new Set<SubscriptionCallback>();

function loadStoredSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.access_token || !parsed?.user) return null;
    return parsed as Session;
  } catch {
    return null;
  }
}

function storeSession(session: Session | null) {
  currentSession = session;
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage may be unavailable */
  }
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

function serializeError(err: any): PostgrestError {
  return {
    message: err?.message || 'Request failed',
    code: String(err?.code || err?.status || '999'),
  };
}

export async function request(path: string, init: RequestInit = {}): Promise<{ res: Response; body: any }> {
  const token = currentSession?.access_token;
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(resolveUrl(path), { ...init, headers });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON response */
  }
  // 401 interceptor: expired/revoked token clears session + notifies app to route to /login.
  if (res.status === 401 && token && !path.startsWith('/api/auth/')) {
    storeSession(null);
    emitAuthEvent('SIGNED_OUT', null);
  }
  return { res, body };
}

function reqError(res: Response, body: any): PostgrestError {
  return {
    message: body?.message || `Request failed with status ${res.status}`,
    code: String(body?.code || res.status),
  };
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

function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  return !!err && typeof err === 'object' && 'message' in err && String((err as Error).message).toLowerCase().includes('failed to fetch');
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
      const form = new FormData();
      form.append('file', cached.blob, entry.fileName);
      const params = new URLSearchParams({ path: entry.path, upsert: 'true' });
      const { res, body } = await request(`/api/storage/${entry.bucket}?${params}`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        failed += 1;
        await updatePendingUpload(entry, {
          status: 'failed',
          attempts: entry.attempts + 1,
          lastError: body?.message || `HTTP ${res.status}`,
        });
        if (res.status === 401 || res.status === 403) break;
        continue;
      }
      await removePendingUpload(entry);
      synced += 1;
    } catch (err) {
      failed += 1;
      await updatePendingUpload(entry, {
        status: 'failed',
        attempts: entry.attempts + 1,
        lastError: serializeError(err).message,
      });
      break;
    }
  }

  return { synced, failed };
}

let syncInFlight: Promise<{ synced: number; failed: number }> | null = null;

export async function syncPendingMutations(): Promise<{ synced: number; failed: number }> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      let synced = 0;
      let failed = 0;
  const userId = currentUserId();
  if (!userId) return { synced: 0, failed: 0 };
  await syncPendingUploads();
  const pending = await getOutboxEntries('pending');
  const failedEntries = (await getOutboxEntries('failed')).filter((e) => (e.attempts || 0) < 5);
  const queue = [...pending, ...failedEntries];

  for (const entry of queue) {
    if (userId && entry.userId && entry.userId !== userId) continue;
    const syncing = await updateOutboxEntry(entry, { status: 'syncing', lastError: undefined });
    try {
      if (entry.operation === 'update' && entry.baseUpdatedAt) {
        const { res: checkRes, body: checkBody } = await request(entry.path);
        if (checkRes.ok && Array.isArray(checkBody?.data)) {
          const localRows = await queryLocalRows(entry.table, entry.filters);
          let conflicted = false;
          for (const remote of checkBody.data) {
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
            // server-wins reconciliation to avoid permanently stuck local edits
            try {
              if (Array.isArray(checkBody?.data) && checkBody.data.length > 0) {
                await markSyncedRows(entry.table, checkBody.data);
              }
            } catch {}
            await removeOutboxEntry(syncing);
            continue;
          }
        }
      }
      const init: RequestInit = { method: entry.method };
      if (entry.method !== 'DELETE') {
        init.headers = { 'Content-Type': 'application/json' };
        init.body = JSON.stringify(entry.payload ?? {});
      }
      const { res, body } = await request(entry.path, init);
      if (!res.ok) {
        failed += 1;
        await updateOutboxEntry(syncing, {
          status: 'failed',
          attempts: entry.attempts + 1,
          lastError: body?.message || `HTTP ${res.status}`,
        });
        if (res.status === 401 || res.status === 403) break;
        continue;
      }
      if (Array.isArray(body?.data) && body.data.length > 0) await markSyncedRows(entry.table, body.data);
      await removeOutboxEntry(syncing);
      synced += 1;
    } catch (err) {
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
    } finally {
      syncInFlight = null;
    }
  })();
  return syncInFlight;
}


// ---------------------------------------------------------------------------
// Query builder (thenable)
// ---------------------------------------------------------------------------
type Filter = OfflineFilter;

class TableQuery<T = any> {
  private pendingUrl: URL | null = null;
  private method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET';
  private bodyPayload: unknown = null;
  private wantsSingle = false;
  private wantsMaybeSingle = false;
  private wantsSelect = false;
  private wantCount = false;
  private headOnly = false;
  private filters: Filter[] = [];
  private orderColumn?: string;
  private orderAscending = true;
  private limitValue?: number;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(private table: string) {
    this.pendingUrl = new URL(`/api/${table}`, window.location.origin);
  }

  // ----- read API -----
  select(columns: string | null = '*', _options: { count?: string; head?: boolean } = {}): this {
    this.wantsSelect = true;
    if (_options?.count === 'exact') this.wantCount = true;
    if (_options?.head) this.headOnly = true;
    const selectCols = columns === null ? '*' : columns;
    if (selectCols && selectCols !== '*' && selectCols !== '*,') {
      this.pendingUrl!.searchParams.set('select', selectCols);
    }
    return this;
  }

  eq(column: string, value: string | number | boolean | null | undefined): this {
    if (value === null || value === undefined) {
      this.filters.push({ type: 'is', column, value: 'null' } as any);
    } else {
      this.filters.push({ type: 'eq', column, value: String(value) });
    }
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

  // Supabase JS accepts "col1.op.val,col2.op.val" OR arrays; used with .or() here.
  or(spec: string): this {
    const clauses = String(spec).split(',');
    for (const clause of clauses) {
      const dotIdx1 = clause.indexOf('.');
      const dotIdx2 = clause.indexOf('.', dotIdx1 + 1);
      if (dotIdx1 > 0 && dotIdx2 > dotIdx1) {
        const col = clause.slice(0, dotIdx1);
        const op = clause.slice(dotIdx1 + 1, dotIdx2);
        const val = clause.slice(dotIdx2 + 1);
        this.filters.push({ type: 'or', column: col, op, value: val });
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
    this.pendingUrl!.searchParams.set('single', 'true');
    return this;
  }

  maybeSingle(): PromiseLike<{ data: T | null; error: PostgrestError | null }> {
    this.wantsMaybeSingle = true;
    return this.execute() as any;
  }

  // ----- write API -----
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

  // ----- execution -----
  private buildSearchParams() {
    const params = this.pendingUrl!.searchParams;
    for (const f of this.filters) {
      if (f.type === 'or') {
        params.append('or', `${f.column}:${f.op}:${f.value}`);
      } else if ((f as any).type === 'is') {
        params.append(`is_${f.column}`, 'null');
      } else {
        params.append(`${f.type}_${f.column}`, f.value);
      }
    }
    if (this.orderColumn) {
      params.set('order', this.orderColumn);
      params.set('ascending', String(this.orderAscending));
    }
    if (this.limitValue !== undefined) params.set('limit', String(this.limitValue));
    if (this.wantCount) params.set('count', 'exact');
    if (this.headOnly) params.set('head', 'true');
  }

  private writeResult(rows: any[]): { data: any; error: PostgrestError | null; count?: number } {
    if (this.wantsSelect) {
      return { data: this.wantsSingle ? rows[0] ?? null : rows, error: null };
    }
    if (this.wantCount) {
      return { data: null, error: null, count: rows.length };
    }
    return { data: null, error: null };
  }

  private async execute(): Promise<{ data: any; error: PostgrestError | null; count?: number }> {
    try {
      const method = this.method;
      if (method === 'GET') {
        this.buildSearchParams();
        const url = this.pendingUrl!.toString();
        let res: Response;
        let body: any;
        try {
          ({ res, body } = await request(url));
        } catch (err) {
          if (!isNetworkError(err) || !isLocalTable(this.table)) throw err;
          const localRows = await queryLocalRows(this.table, this.filters, this.orderColumn, this.orderAscending, this.limitValue);
          if (this.headOnly) return { data: null, error: null, count: localRows.length };
          if (this.wantCount) return { data: localRows, error: null, count: localRows.length };
          return localResultForRows(localRows, this.wantsSingle, this.wantsMaybeSingle);
        }
        if (this.headOnly) {
          return { data: null, error: res.ok ? null : reqError(res, body), count: body?.count };
        }
        if (!res.ok) {
          return { data: null, error: body?.error || reqError(res, body) };
        }
        if (this.wantsMaybeSingle && body?.error?.code === 'PGRST116') {
          return { data: null, error: null };
        }
        const rows = Array.isArray(body?.data) ? body.data : body?.data && typeof body.data === 'object' ? [body.data] : [];
        if (rows.length > 0 && isLocalTable(this.table)) {
          await cacheRows(this.table, rows);
        }
        if (isLocalTable(this.table)) {
          const localRows = await queryLocalRows(this.table, this.filters, this.orderColumn, this.orderAscending, this.limitValue);
          if (localRows.some((row) => row.sync_status === 'pending')) {
            if (this.wantCount) return { ...(body as any), data: localRows, error: null, count: localRows.length };
            return localResultForRows(localRows, this.wantsSingle, this.wantsMaybeSingle);
          }
        }
        if (this.wantCount) {
          const headCount = await fetchCount(this.table, this.filters as Filter[], body);
          return { ...(body as any), data: (body as any)?.data ?? null, error: null, count: headCount };
        }
        return body;
      }

      const tablePath = buildTablePath(this.table, this.filters);
      const init: RequestInit = { method };
      if (this.bodyPayload != null) {
        init.headers = { 'Content-Type': 'application/json' };
        init.body = JSON.stringify(this.bodyPayload);
      }
      let res: Response;
      let body: any;
      try {
        ({ res, body } = await request(tablePath, init));
      } catch (err) {
        if (!isNetworkError(err) || !isLocalTable(this.table)) throw err;
        if (method === 'POST') {
          const optimisticRows = await applyLocalInsert(this.table, this.bodyPayload as any, currentUserId());
          await enqueueOutbox({
            table: this.table,
            operation: 'insert',
            method: 'POST',
            path: tablePath,
            payload: this.bodyPayload,
            filters: [],
            userId: currentUserId(),
          });
          return this.writeResult(optimisticRows);
        }
        if (method === 'PATCH') {
          const beforeRows = await queryLocalRows(this.table, this.filters);
          const updatedAts = beforeRows.map((row) => row.updated_at).filter(Boolean).sort();
          const optimisticRows = await applyLocalUpdate(
            this.table,
            (this.bodyPayload || {}) as Record<string, any>,
            this.filters,
            currentUserId()
          );
          await enqueueOutbox({
            table: this.table,
            operation: 'update',
            method: 'PATCH',
            path: tablePath,
            payload: this.bodyPayload,
            filters: this.filters,
            userId: currentUserId(),
            baseUpdatedAt: updatedAts[updatedAts.length - 1],
          });
          return this.writeResult(optimisticRows);
        }
        if (method === 'DELETE') {
          const deletedRows = await applyLocalDelete(this.table, this.filters);
          await enqueueOutbox({
            table: this.table,
            operation: 'delete',
            method: 'DELETE',
            path: tablePath,
            filters: this.filters,
            userId: currentUserId(),
          });
          return this.writeResult(deletedRows);
        }
        throw err;
      }
      if (!res.ok) {
        return { data: null, error: body?.error || reqError(res, body) };
      }
      const rows: any[] = body?.data ?? [];
      if (isLocalTable(this.table)) {
        if (method === 'DELETE') {
          await applyLocalDelete(this.table, this.filters);
        } else if (rows.length > 0) {
          await cacheRows(this.table, rows);
        }
      }
      return this.writeResult(rows);
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  }

  private _promise: Promise<{ data: any; error: PostgrestError | null; count?: number }> | null = null;

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: (value: { data: any; error: PostgrestError | null; count?: number }) => TResult1 | PromiseLike<TResult1>,
    onrejected?: (reason: unknown) => TResult2 | PromiseLike<TResult2>
  ) {
    if (!this._promise) this._promise = this.execute();
    return this._promise.then(onfulfilled as any, onrejected as any);
  }
}

async function fetchCount(_table: string, _filters: Filter[], getBody: any): Promise<number | undefined> {
  if (typeof getBody?.count === 'number') return getBody.count;
  if (getBody && typeof getBody === 'object' && 'count' in getBody) return getBody.count;
  return undefined;
}

// ---------------------------------------------------------------------------
// Auth API
// ---------------------------------------------------------------------------
const auth = {
  async getSession(): Promise<{ data: { session: Session | null }; error: null }> {
    const stored = currentSession;
    if (!stored) return { data: { session: null }, error: null };
    try {
      const { body } = await request('/api/auth/me');
      if (!body?.user) {
        storeSession(null);
        emitAuthEvent('SIGNED_OUT', null);
        return { data: { session: null }, error: null };
      }
    } catch {
      const nowSeconds = Math.floor(Date.now() / 1000);
      if (stored.expires_at && nowSeconds > stored.expires_at) {
        storeSession(null);
        emitAuthEvent('SIGNED_OUT', null);
        return { data: { session: null }, error: null };
      }
    }
    return { data: { session: stored }, error: null };
  },

  async getUser(): Promise<{ data: { user: User | null }; error: null }> {
    const { data } = await auth.getSession();
    return { data: { user: data.session?.user ?? null }, error: null };
  },

  async signInWithPassword({ email, password }: { email: string; password: string }) {
    try {
      const { res, body } = await request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) return { data: { user: null, session: null }, error: reqError(res, body) };
      storeSession(body.session);
      emitAuthEvent('SIGNED_IN', body.session);
      return { data: { user: body.user, session: body.session }, error: null };
    } catch (err) {
      if (isNetworkError(err)) {
        return { data: { user: null, session: null }, error: { message: 'Unable to reach the server. Please check your connection.', code: 'OFFLINE' } };
      }
      return { data: { user: null, session: null }, error: serializeError(err) };
    }
  },

  async signUp({
    email,
    password,
    options,
  }: {
    email: string;
    password: string;
    options?: { data?: Record<string, unknown> };
  }) {
    try {
      const meta = options?.data || {};
      const { res, body } = await request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: email,
          password,
          full_name: meta.full_name,
          law_school: meta.law_school,
        }),
      });
      if (!res.ok) return { data: { user: null, session: null }, error: reqError(res, body) };
      if (body?.pending) {
        return { data: { user: body.user, session: null, pending: true, message: body.message }, error: null };
      }
      storeSession(body.session);
      emitAuthEvent('SIGNED_IN', body.session);
      return { data: { user: body.user, session: body.session }, error: null };
    } catch (err) {
      return { data: { user: null, session: null }, error: serializeError(err) };
    }
  },

  async signOut() {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } catch {
      /* local sign-out is enough */
    }
    storeSession(null);
    try {
      await clearLocalData();
    } catch {
      /* device cache wipe is best-effort */
    }
    emitAuthEvent('SIGNED_OUT', null);
    return { error: null };
  },

  async updateAccount({ username, password }: { username?: string; password?: string }) {
    try {
      const { res, body } = await request('/api/auth/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      if (body?.user) {
        const { data } = await auth.getSession();
        if (data.session) {
          data.session.user = body.user;
          storeSession(data.session);
          emitAuthEvent('USER_UPDATED', data.session);
        }
      }
      return { data: body, error: null };
    } catch (err: any) {
      return { data: null, error: serializeError(err) };
    }
  },

  /** Super-admin user administration (GET/DELETE /api/auth/users). */
  async listUsers(): Promise<{ data: AdminUserRow[] | null; error: PostgrestError | null }> {
    try {
      const { res, body } = await request('/api/auth/users');
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async setUserRole(userId: string, role: number) {
    try {
      const { res, body } = await request(`/api/auth/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async deleteUser(userId: string) {
    try {
      const { res, body } = await request(`/api/auth/users/${userId}`, { method: 'DELETE' });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async createUserAdmin(payload: any) {
    try {
      const { res, body } = await request('/api/auth/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async approveUser(userId: string, status: string) {
    try {
      const { res, body } = await request(`/api/auth/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approval_status: status }),
      });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async assignRole(userId: string, roleId: string | null) {
    try {
      const { res, body } = await request(`/api/auth/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role_id: roleId }),
      });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async listRoles() {
    try {
      const { res, body } = await request('/api/auth/roles');
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async createRole(payload: any) {
    try {
      const { res, body } = await request('/api/auth/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async updateRole(id: string, payload: any) {
    try {
      const { res, body } = await request(`/api/auth/roles/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async deleteRole(id: string) {
    try {
      const { res, body } = await request(`/api/auth/roles/${id}`, { method: 'DELETE' });
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  async getPermissions() {
    try {
      const { res, body } = await request('/api/auth/permissions');
      if (!res.ok) return { data: null, error: reqError(res, body) };
      return { data: body.data, error: null };
    } catch (err) {
      return { data: null, error: serializeError(err) };
    }
  },

  onAuthStateChange(callback: SubscriptionCallback) {
    authListeners.add(callback);
    // Deliver the initial state asynchronously, like supabase-js.
    Promise.resolve().then(() => {
      callback(currentSession ? 'INITIAL_SESSION' : 'INITIAL_SESSION', currentSession);
    });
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

  /** Fetch the signed-in user's profile row (used by AuthContext). */
  async fetchProfile(userId: string): Promise<Record<string, any> | null> {
    let { data } = await db.from('profiles').select('*').eq('id', userId).single();
    if (data) return data;
    // Create the profile row if it does not exist yet (post-signup backfill).
    const email = currentSession?.user?.email ?? '';
    const fallbackName = (currentSession?.user?.user_metadata?.full_name as string) || email.split('@')[0] || 'Law Student';
    ({ data } = await db
      .from('profiles')
      .insert({ id: userId, full_name: fallbackName, email })
      .select()
      .single());
    return data ?? null;
  },
};

// ---------------------------------------------------------------------------
// Storage API
// ---------------------------------------------------------------------------
const storage = {
  from(bucket: string) {
    return {
      async upload(path: string, fileBody: File | Blob, options: { upsert?: boolean } = {}) {
        try {
          const form = new FormData();
          form.append('file', fileBody as Blob, 'blob');
          const params = new URLSearchParams({ path, upsert: String(!!options.upsert) });
          const { res, body } = await request(`/api/storage/${bucket}?${params}`, {
            method: 'POST',
            body: form,
          });
          if (!res.ok) {
            return { data: null, error: { message: body?.message || 'Upload failed' } };
          }
          await cacheFile(bucket, path, fileBody as Blob, currentUserId());
          return { data: body.data, error: null };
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
          const token = currentSession?.access_token;
          const headers: Record<string, string> = {};
          if (token) headers.Authorization = `Bearer ${token}`;
          const res = await fetch(resolveUrl(`/api/storage/${bucket}/${cleanPath}`), { headers });
          if (!res.ok) {
            const cached = await getCachedFile(bucket, cleanPath);
            if (cached) return { data: cached.blob, error: null };
            return { data: null, error: { message: `Download failed with status ${res.status}` } };
          }
          const blob = await res.blob();
          await cacheFile(bucket, cleanPath, blob, currentUserId());
          return { data: blob, error: null };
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
          const results = await Promise.all(
            paths.map(async (p) => {
              const { res, body } = await request(
                `/api/storage/${bucket}/${p.replace(/^\/+/, '')}`,
                { method: 'DELETE' }
              );
              return res.ok ? null : reqError(res, body);
            })
          );
          const error = results.find(Boolean) ?? null;
          if (!error) {
            await Promise.all(paths.map((p) => deleteCachedFile(bucket, p)));
          }
          return { data: {}, error };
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

// ---------------------------------------------------------------------------
// Functions API (local OCR endpoint on the own backend)
// ---------------------------------------------------------------------------
const functions = {
  async invoke(name: string, options: { body?: unknown } = {}) {
    try {
      const { res, body } = await request(`/api/functions/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options.body ?? {}),
      });
      if (!res.ok) {
        return { data: null, error: { message: body?.message || `Function ${name} failed` } };
      }
      return { data: body, error: null };
    } catch (err: any) {
      return { data: null, error: { message: err.message || 'Function invoke failed' } };
    }
  },
};

// ---------------------------------------------------------------------------
// Public surface — export name kept as `supabase` so the migration from
// @supabase/supabase-js was a one-line import change per file.
// ---------------------------------------------------------------------------
export const db = {
  from(table: string) {
    return new TableQuery(table);
  },
};

export const supabase = { auth, storage, functions, ...db };
export default supabase;
