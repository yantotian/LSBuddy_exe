'use strict';

module.exports = {
  id: '0008_study_notes_sort_order',
  name: 'Add sort_order to study_notes',
  up(db) {
    try {
      db.exec('ALTER TABLE study_notes ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;');
    } catch (err) {
      // Column may already exist; ignore.
    }
    try {
      db.exec(`
        WITH ordered AS (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY updated_at DESC, created_at DESC) as rn
          FROM study_notes
        )
        UPDATE study_notes
        SET sort_order = (SELECT rn FROM ordered WHERE ordered.id = study_notes.id);
      `);
    } catch (err) {
      // best-effort backfill
    }
  },
};
