'use strict';

const SQL = `
CREATE TABLE IF NOT EXISTS legal_maxims (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  maxim TEXT NOT NULL,
  meaning TEXT,
  source TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_legal_maxims_user_id ON legal_maxims(user_id);
CREATE INDEX IF NOT EXISTS idx_legal_maxims_subject_id ON legal_maxims(subject_id);
`;

module.exports = {
  id: '0006_legal_maxims',
  name: 'Legal maxims table',
  up(db) {
    db.exec(SQL);
  },
};
