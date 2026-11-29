import { beforeEach, describe, expect, it, vi } from 'vitest';

const { state } = vi.hoisted(() => ({
  state: { existing: {} as Record<string, any[]>, inserted: {} as Record<string, any[]> },
}));

vi.mock('@/db/client', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: async () => ({ data: state.existing[table] || [], error: null }),
        in: async (_column: string, values: string[]) => ({
          data: (state.existing[table] || []).filter((row) => values.includes(row.case_digest_id)),
          error: null,
        }),
      }),
      insert: async (rows: any[]) => {
        state.inserted[table] = rows;
        return { error: null };
      },
    }),
  },
}));

const { mergeBackup, parseBackupFile } = await import('./backupImport');

const payload = {
  exported_at: '2026-11-29T00:00:00.000Z',
  user_username: 'admin@lexstudious.local',
  data: {
    subjects: [{ id: 's1', subject_name: 'Civil Law' }],
    case_digests: [
      {
        id: 'd1',
        case_title: 'Oposa v. Factoran',
        subject_id: 's1',
        case_digest_issues: [{ id: 'i1', issue_text: 'Standing', ruling_text: 'Granted' }],
        case_digest_authorities: [{ id: 'a1', authority_title: 'Constitution', authority_type: 'statute' }],
      },
    ],
    study_notes: [{ id: 'n1', title: 'Note', content: 'Body', subject_id: 'missing' }],
  },
};

describe('backupImport', () => {
  beforeEach(() => {
    state.existing = {};
    state.inserted = {};
  });

  it('extracts nested digest issues and authorities into the preview', () => {
    const parsed = parseBackupFile(JSON.stringify(payload), 'backup.json');
    expect(parsed.preview.total).toBe(5);
    expect(parsed.rowsByTable.case_digest_issues).toHaveLength(1);
    expect(parsed.rowsByTable.case_digest_authorities).toHaveLength(1);
    expect(parsed.rowsByTable.case_digests[0].case_digest_issues).toBeUndefined();
  });

  it('rejects files without study records', () => {
    expect(() => parseBackupFile(JSON.stringify({ data: {} }), 'empty.json')).toThrow(/No LexStudious study records/);
  });

  it('merges missing records and scopes them to the signed-in user', async () => {
    state.existing = { subjects: [{ id: 's1' }] };
    const parsed = parseBackupFile(JSON.stringify(payload), 'backup.json');
    const result = await mergeBackup(parsed, 'user-2');

    expect(result.totalInserted).toBe(4);
    expect(result.inserted.subjects).toBe(0);
    expect(result.skipped.subjects).toBe(1);
    expect(result.inserted.case_digests).toBe(1);
    expect(result.inserted.case_digest_issues).toBe(1);
    expect(result.inserted.case_digest_authorities).toBe(1);
    expect(result.inserted.study_notes).toBe(1);
    expect(state.inserted.case_digests[0].user_id).toBe('user-2');
    expect(state.inserted.study_notes[0].subject_id).toBeNull();
  });
});
