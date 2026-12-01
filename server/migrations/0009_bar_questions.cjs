'use strict';

const SQL = `
CREATE TABLE IF NOT EXISTS bar_questions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  question_text TEXT NOT NULL,
  preferred_answer TEXT NOT NULL,
  question_type TEXT NOT NULL DEFAULT 'essay',
  difficulty TEXT NOT NULL DEFAULT 'medium',
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bar_questions_user_id ON bar_questions(user_id);
CREATE INDEX IF NOT EXISTS idx_bar_questions_subject_id ON bar_questions(subject_id);
`;

module.exports = {
  id: '0009_bar_questions',
  name: 'Bar questions table',
  up(db) {
    db.exec(SQL);
  },
};
