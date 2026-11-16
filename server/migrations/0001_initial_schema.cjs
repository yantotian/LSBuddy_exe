'use strict';

const SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  role INTEGER NOT NULL DEFAULT 0,
  raw_user_meta_data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT,
  email TEXT,
  law_school TEXT,
  year_level TEXT DEFAULT '1L',
  preferred_font TEXT DEFAULT 'PlayfairDisplay',
  preferred_font_size TEXT DEFAULT '14px',
  preferred_paper_size TEXT DEFAULT 'A4',
  preferred_line_spacing TEXT DEFAULT '1.5',
  default_template TEXT DEFAULT 'standard',
  hide_empty_sections INTEGER DEFAULT 1,
  include_personal_notes INTEGER DEFAULT 1,
  note_type TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subjects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_name TEXT NOT NULL,
  course_code TEXT,
  professor_name TEXT,
  academic_year TEXT,
  semester TEXT,
  description TEXT,
  color_tag TEXT DEFAULT '#8B1E1E',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS case_digests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  case_title TEXT NOT NULL,
  petitioner TEXT,
  respondent TEXT,
  gr_number TEXT,
  decision_date TEXT,
  court TEXT DEFAULT 'Supreme Court of the Philippines',
  division TEXT,
  ponente TEXT,
  area_of_law TEXT,
  related_subject TEXT,
  facts TEXT,
  procedural_history TEXT,
  ratio_decidendi TEXT,
  doctrine TEXT,
  application_analysis TEXT,
  disposition TEXT,
  personal_notes TEXT,
  source_url TEXT,
  template_type TEXT NOT NULL DEFAULT 'standard',
  custom_sections TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  tags TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS case_digest_issues (
  id TEXT PRIMARY KEY,
  case_digest_id TEXT NOT NULL REFERENCES case_digests(id) ON DELETE CASCADE,
  issue_text TEXT NOT NULL,
  ruling_text TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS case_digest_authorities (
  id TEXT PRIMARY KEY,
  case_digest_id TEXT NOT NULL REFERENCES case_digests(id) ON DELETE CASCADE,
  authority_title TEXT NOT NULL,
  authority_type TEXT NOT NULL,
  citation TEXT,
  relevant_provision TEXT,
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  case_digest_id TEXT REFERENCES case_digests(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  note_type TEXT,
  tags TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'pending',
  estimated_duration INTEGER DEFAULT 60,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS examinations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  examination_type TEXT NOT NULL DEFAULT 'midterm',
  examination_date TEXT NOT NULL,
  topics_covered TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS legal_citations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  authority_type TEXT NOT NULL DEFAULT 'jurisprudence',
  authority_title TEXT NOT NULL,
  citation TEXT,
  gr_number TEXT,
  decision_date TEXT,
  provision TEXT,
  source_url TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  document_type TEXT DEFAULT 'outline',
  file_path TEXT,
  external_url TEXT,
  file_type TEXT,
  file_size INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flashcards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  deck_name TEXT NOT NULL DEFAULT 'Codal Provisions',
  category TEXT DEFAULT 'Civil Law',
  front_text TEXT NOT NULL,
  back_text TEXT NOT NULL,
  confidence_level TEXT DEFAULT 'new',
  leitner_box INTEGER DEFAULT 1,
  review_count INTEGER DEFAULT 0,
  last_reviewed_at TEXT,
  next_review_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS storage_objects (
  id TEXT PRIMARY KEY,
  bucket_id TEXT NOT NULL,
  name TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  size INTEGER,
  mime_type TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(bucket_id, name)
);

CREATE INDEX IF NOT EXISTS idx_subjects_user_id ON subjects(user_id);
CREATE INDEX IF NOT EXISTS idx_case_digests_user_id ON case_digests(user_id);
CREATE INDEX IF NOT EXISTS idx_case_digests_subject_id ON case_digests(subject_id);
CREATE INDEX IF NOT EXISTS idx_digest_issues_digest_id ON case_digest_issues(case_digest_id);
CREATE INDEX IF NOT EXISTS idx_digest_auth_digest_id ON case_digest_authorities(case_digest_id);
CREATE INDEX IF NOT EXISTS idx_notes_user_id ON study_notes(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON study_tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_exams_user_id ON examinations(user_id);
CREATE INDEX IF NOT EXISTS idx_citations_user_id ON legal_citations(user_id);
CREATE INDEX IF NOT EXISTS idx_docs_user_id ON study_documents(user_id);
CREATE INDEX IF NOT EXISTS idx_flashcards_user_id ON flashcards(user_id);

CREATE TABLE IF NOT EXISTS legal_papers (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  gr_number TEXT,
  decision_date TEXT,
  ponente TEXT,
  source_portal_id TEXT,
  source_portal_name TEXT,
  source_url TEXT,
  snippet TEXT,
  legal_subject TEXT,
  doctrine TEXT,
  year TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_legal_papers_portal ON legal_papers(source_portal_id);
`;

module.exports = {
  id: '0001_initial_schema',
  name: 'Initial schema (all base tables)',
  up(db) {
    db.exec(SQL);
  },
};
