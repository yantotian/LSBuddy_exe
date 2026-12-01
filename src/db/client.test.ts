import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const fetchMock = vi.fn();
  const noop = vi.fn(async () => undefined);
  return {
    fetchMock,
    applyLocalDelete: noop,
    applyLocalInsert: vi.fn(async () => []),
    applyLocalUpdate: vi.fn(async () => []),
    cacheFile: vi.fn(async () => undefined),
    cacheRows: vi.fn(async () => undefined),
    deleteCachedFile: vi.fn(async () => undefined),
    detectConflict: vi.fn(() => null),
    enqueueOutbox: vi.fn(async () => ({})),
    enqueuePendingUpload: vi.fn(async () => ({})),
    getCachedFile: vi.fn(async () => undefined),
    getOutboxEntries: vi.fn(async () => []),
    isLocalTable: vi.fn(() => true),
    listPendingUploads: vi.fn(async () => []),
    markSyncedRows: vi.fn(async () => undefined),
    queryLocalRows: vi.fn(async () => []),
    recordConflict: vi.fn(async () => ({})),
    removeOutboxEntry: vi.fn(async () => undefined),
    removePendingUpload: vi.fn(async () => undefined),
    updateOutboxEntry: vi.fn(async (entry) => entry),
    updatePendingUpload: vi.fn(async (entry) => entry),
  };
});

vi.mock('@/offline/localDb', () => ({
  applyLocalDelete: mocks.applyLocalDelete,
  applyLocalInsert: mocks.applyLocalInsert,
  applyLocalUpdate: mocks.applyLocalUpdate,
  cacheFile: mocks.cacheFile,
  cacheRows: mocks.cacheRows,
  deleteCachedFile: mocks.deleteCachedFile,
  detectConflict: mocks.detectConflict,
  enqueueOutbox: mocks.enqueueOutbox,
  enqueuePendingUpload: mocks.enqueuePendingUpload,
  getCachedFile: mocks.getCachedFile,
  getOutboxEntries: mocks.getOutboxEntries,
  isLocalTable: mocks.isLocalTable,
  listPendingUploads: mocks.listPendingUploads,
  markSyncedRows: mocks.markSyncedRows,
  queryLocalRows: mocks.queryLocalRows,
  recordConflict: mocks.recordConflict,
  removeOutboxEntry: mocks.removeOutboxEntry,
  removePendingUpload: mocks.removePendingUpload,
  updateOutboxEntry: mocks.updateOutboxEntry,
  updatePendingUpload: mocks.updatePendingUpload,
}));

import { db, request, supabase } from './client';

describe('db client requests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mocks.fetchMock);
  });

  it('routes table queries to the configured API base URL', async () => {
    mocks.fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ data: [], error: null }),
    } as any);

    await db.from('subjects').select('*').eq('id', '42');

    const calledUrl = String(mocks.fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('/rest/v1/subjects');
    expect(calledUrl).toContain('id=eq.42');
  });

  it('caches and queues uploads while offline', async () => {
    mocks.fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const blob = new Blob(['hello'], { type: 'text/plain' });

    const result = await supabase.storage.from('documents').upload('a/b.txt', blob, { upsert: true });

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ path: 'a/b.txt', offline: true });
    expect(mocks.cacheFile).toHaveBeenCalled();
    expect(mocks.enqueuePendingUpload).toHaveBeenCalled();
  });

  it('returns cached file contents for offline downloads', async () => {
    mocks.fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    mocks.getCachedFile.mockResolvedValue({ blob: new Blob(['cached'], { type: 'text/plain' }) } as any);

    const result = await supabase.storage.from('documents').download('a/b.txt');

    expect(result.error).toBeNull();
    await expect((result.data as Blob).text()).resolves.toBe('cached');
  });

  it('attaches the signed-in token to knowledge search proxy requests', async () => {
    const getSession = vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'test-token' } as any },
      error: null,
    });
    mocks.fetchMock.mockResolvedValue({ ok: true, json: async () => ({ items: [] }) } as any);

    await request('/api/juris/search?dataset=jurisprudence&q=due%20process');

    const init = mocks.fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test-token');
    getSession.mockRestore();
  });

  it('keeps caller headers on authenticated detail requests', async () => {
    const getSession = vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'test-token' } as any },
      error: null,
    });
    mocks.fetchMock.mockResolvedValue({ ok: true, json: async () => ({ result: [] }) } as any);

    await request('/api/qdrant/juris-decisions/retrieve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ids: [], with_payload: true }),
    });

    const init = mocks.fetchMock.mock.calls[0][1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get('Authorization')).toBe('Bearer test-token');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Accept')).toBe('application/json');
    getSession.mockRestore();
  });

  it('does not overwrite an explicit Authorization header', async () => {
    const getSession = vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'test-token' } as any },
      error: null,
    });
    mocks.fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) } as any);

    await request('/api/juris/search?dataset=jurisprudence&q=due%20process', {
      headers: { Authorization: 'Bearer explicit-token' },
    });

    const init = mocks.fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer explicit-token');
    expect(getSession).not.toHaveBeenCalled();
    getSession.mockRestore();
  });

  it('calls juris.ph directly when using hosted Supabase', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://cgctdenofvpluamhfqjv.supabase.co');
    const { request: hostedRequest } = await import('./client');
    mocks.fetchMock.mockResolvedValue({ ok: true, json: async () => ({ items: [] }) } as any);

    await hostedRequest('/api/juris/search?dataset=jurisprudence&q=privacy&limit=1');

    expect(String(mocks.fetchMock.mock.calls[0][0])).toBe(
      'https://juris.ph/api/v1/search?dataset=jurisprudence&q=privacy&limit=1'
    );
    const init = mocks.fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get('Authorization')).toBeNull();
    vi.unstubAllEnvs();
  });

  it('calls juris qdrant directly when using hosted Supabase', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://cgctdenofvpluamhfqjv.supabase.co');
    const { request: hostedRequest } = await import('./client');
    mocks.fetchMock.mockResolvedValue({ ok: true, json: async () => ({ result: [] }) } as any);

    await hostedRequest('/api/qdrant/juris-decisions/retrieve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ['x'], with_payload: true }),
    });

    expect(String(mocks.fetchMock.mock.calls[0][0])).toBe(
      'https://juris.ph/api/qdrant/juris-decisions/retrieve'
    );
    const init = mocks.fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    vi.unstubAllEnvs();
  });
});
