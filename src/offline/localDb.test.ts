import { describe, expect, it } from 'vitest';
import { detectConflict, isLocalTable, matchesFilters, mergeRemoteRows, withSyncStatus, type LocalRecord } from './localDb';

describe('isLocalTable', () => {
  it('recognizes supported tables', () => {
    expect(isLocalTable('subjects')).toBe(true);
    expect(isLocalTable('flashcards')).toBe(true);
    expect(isLocalTable('bar_questions')).toBe(true);
  });

  it('rejects unsupported tables', () => {
    expect(isLocalTable('unknown_table')).toBe(false);
  });
});

describe('matchesFilters', () => {
  const record: LocalRecord = {
    id: '1',
    user_id: 'user-1',
    subject_id: 'subject-1',
    case_title: 'People v Cruz',
    tags: ['criminal-law'],
  };

  it('matches equality filters', () => {
    expect(matchesFilters(record, [{ type: 'eq', column: 'user_id', value: 'user-1' }])).toBe(true);
    expect(matchesFilters(record, [{ type: 'eq', column: 'user_id', value: 'other' }])).toBe(false);
  });

  it('matches set membership filters', () => {
    expect(matchesFilters(record, [{ type: 'in', column: 'subject_id', value: 'subject-1,subject-2' }])).toBe(true);
  });

  it('matches ilike filters', () => {
    expect(matchesFilters(record, [{ type: 'ilike', column: 'case_title', value: '%Cruz%' }])).toBe(true);
  });

  it('treats multiple or filters as alternatives', () => {
    expect(
      matchesFilters(record, [
        { type: 'or', column: 'case_title', op: 'ilike', value: '%Missing%' },
        { type: 'or', column: 'case_title', op: 'ilike', value: '%Cruz%' },
      ])
    ).toBe(true);
  });

  it('requires both and and or groups to match', () => {
    expect(
      matchesFilters(record, [
        { type: 'eq', column: 'user_id', value: 'user-1' },
        { type: 'or', column: 'case_title', op: 'ilike', value: '%Missing%' },
      ])
    ).toBe(false);
  });
});

describe('withSyncStatus', () => {
  it('returns copies with the requested status', () => {
    const rows: LocalRecord[] = [{ id: '1', sync_status: 'pending' }];
    const synced = withSyncStatus(rows, 'synced');

    expect(synced[0]).toEqual({ id: '1', sync_status: 'synced' });
    expect(rows[0].sync_status).toBe('pending');
  });
});

describe('mergeRemoteRows', () => {
  it('preserves pending local rows when remote data arrives', () => {
    const localRows: LocalRecord[] = [
      { id: 'pending', title: 'Local edit', sync_status: 'pending' },
      { id: 'synced', title: 'Old', sync_status: 'synced' },
    ];
    const remoteRows: LocalRecord[] = [
      { id: 'pending', title: 'Remote edit' },
      { id: 'synced', title: 'Remote copy' },
      { id: 'new', title: 'New remote' },
    ];

    expect(mergeRemoteRows(localRows, remoteRows)).toEqual([
      { id: 'synced', title: 'Remote copy', sync_status: 'synced' },
      { id: 'new', title: 'New remote', sync_status: 'synced' },
    ]);
  });
});

describe('detectConflict', () => {
  it('detects remote changes after a local offline edit', () => {
    expect(
      detectConflict(
        { id: '1', updated_at: '2026-11-07T03:00:00.000Z' },
        { id: '1', updated_at: '2026-11-07T04:00:00.000Z' },
        '2026-11-07T02:00:00.000Z'
      )
    ).toBe('update-update');
  });

  it('does not treat untouched or older remote rows as conflicts', () => {
    expect(
      detectConflict(
        { id: '1', updated_at: '2026-11-07T04:00:00.000Z' },
        { id: '1', updated_at: '2026-11-07T01:00:00.000Z' },
        '2026-11-07T02:00:00.000Z'
      )
    ).toBeNull();
  });
});
