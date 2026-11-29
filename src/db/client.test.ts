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

import { db, supabase } from './client';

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
});
