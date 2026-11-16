'use strict';

module.exports = {
  id: '0005_subject_schedule',
  name: 'Add schedule JSON column to subjects',
  up(db) {
    const cols = db.prepare('PRAGMA table_info(subjects)').all().map((c) => c.name);
    if (!cols.includes('schedule')) {
      db.exec("ALTER TABLE subjects ADD COLUMN schedule TEXT NOT NULL DEFAULT '[]'");
    }
  },
};
