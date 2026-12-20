/**
 * LexStudious local database layer.
 * SQLite database (file: server/data/lexstudious.db) — replaces Supabase Postgres.
 * Column names and table names match the original schema so the REST API is
 * a drop-in replacement for the PostgREST endpoints the frontend used.
 *
 * Schema is applied through versioned migration files in server/migrations/.
 */
import './loadEnv.js';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const __dirname = (() => { try { return path.dirname(fileURLToPath(import.meta.url)); } catch { return process.cwd(); } })();
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'lexstudious.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Schema migrations (versioned)
// ---------------------------------------------------------------------------
// Migration files live in server/migrations/*.cjs and are applied in filename
// order. Each migration runs once and is recorded in schema_migrations.
db.exec(`
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT,
  applied_at TEXT NOT NULL
);
`);

const require = createRequire(typeof __filename === 'string' ? __filename : (import.meta.url || process.cwd()));

function runMigrations() {
  const migrationsDir = process.env.MIGRATIONS_DIR
    ? path.resolve(process.env.MIGRATIONS_DIR)
    : path.join(__dirname, 'migrations');
  if (!fs.existsSync(migrationsDir)) return;
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => /^\d+_.*\.cjs$/.test(f))
    .sort();
  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
  );
  for (const file of files) {
    const mod = require(path.join(migrationsDir, file));
    const version = (mod && mod.id) || file.replace(/\.cjs$/, '');
    if (applied.has(version)) continue;
    const tx = db.transaction(() => {
      if (typeof mod.up === 'function') mod.up(db);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?,?,?)').run(
        version,
        (mod && mod.name) || file,
        now()
      );
    });
    tx();
    console.log(`[db] applied migration ${version}`);
  }
}

runMigrations();

// ---------------------------------------------------------------------------
// Table metadata for the generic REST layer
// ---------------------------------------------------------------------------

/** Columns stored as JSON (arrays / objects) that must be serialized on write. */
export const JSON_COLUMNS = {
  case_digests: ['tags', 'custom_sections'],
  study_notes: ['tags'],
  subjects: ['schedule'],
};

/** Boolean columns; SQLite stores 0/1, the API returns true/false. */
export const BOOL_COLUMNS = {
  profiles: ['hide_empty_sections', 'include_personal_notes', 'is_super_admin'],
  case_digests: ['is_favorite'],
  users: ['is_anonymous'],
};

/** Tables scoped by a user_id owner column. */
export const USER_OWNED_TABLES = [
  'subjects',
  'case_digests',
  'study_notes',
  'study_tasks',
  'examinations',
  'legal_citations',
  'study_documents',
  'flashcards',
  'legal_maxims',
  'bar_questions',
];

/** Child tables whose ownership flows through a parent row. */
export const CHILD_TABLES = {
  case_digest_issues: { parentTable: 'case_digests', fk: 'case_digest_id' },
  case_digest_authorities: { parentTable: 'case_digests', fk: 'case_digest_id' },
};

export const ALL_TABLES = [
  ...USER_OWNED_TABLES,
  ...Object.keys(CHILD_TABLES),
  'profiles',
];

/** Columns that get automatic timestamps on insert/update. */
export const TIMESTAMPS = ['created_at', 'updated_at'];

/** Exact column sets per table — payloads are pruned to these on write. */
export const TABLE_COLUMNS = {
  profiles: [
    'id', 'full_name', 'email', 'law_school', 'year_level', 'preferred_font',
    'preferred_font_size', 'preferred_paper_size', 'preferred_line_spacing',
    'default_template', 'hide_empty_sections', 'include_personal_notes',
    'note_type', 'is_super_admin', 'role_id', 'approval_status',
    'created_at', 'updated_at',
  ],
  subjects: [
    'id', 'user_id', 'subject_name', 'course_code', 'professor_name',
    'academic_year', 'semester', 'description', 'color_tag', 'schedule', 'created_at', 'updated_at',
  ],
  case_digests: [
    'id', 'user_id', 'subject_id', 'case_title', 'petitioner', 'respondent',
    'gr_number', 'decision_date', 'court', 'division', 'ponente', 'area_of_law',
    'related_subject', 'facts', 'procedural_history', 'arguments_contentions', 'ratio_decidendi', 'doctrine',
    'application_analysis', 'disposition', 'personal_notes', 'source_url',
    'pdf_path', 'template_type', 'custom_sections', 'status', 'is_favorite', 'tags',
    'created_at', 'updated_at',
  ],
  case_digest_issues: [
    'id', 'case_digest_id', 'issue_text', 'ruling_text', 'sort_order', 'created_at',
  ],
  case_digest_authorities: [
    'id', 'case_digest_id', 'authority_title', 'authority_type', 'citation',
    'relevant_provision', 'notes', 'sort_order', 'legal_citation_id', 'created_at',
  ],
  study_notes: [
    'id', 'user_id', 'subject_id', 'case_digest_id', 'title', 'content',
    'note_type', 'tags', 'sort_order', 'created_at', 'updated_at',
  ],
  study_tasks: [
    'id', 'user_id', 'subject_id', 'title', 'description', 'due_date', 'priority',
    'status', 'estimated_duration', 'completed_at', 'created_at', 'updated_at',
  ],
  examinations: [
    'id', 'user_id', 'subject_id', 'examination_type', 'examination_date',
    'topics_covered', 'notes', 'status', 'created_at', 'updated_at',
  ],
  legal_citations: [
    'id', 'user_id', 'subject_id', 'authority_type', 'authority_title', 'citation',
    'gr_number', 'decision_date', 'provision', 'source_url', 'notes', 'citation_key',
    'created_at', 'updated_at',
  ],
  study_documents: [
    'id', 'user_id', 'subject_id', 'title', 'document_type', 'file_path',
    'external_url', 'file_type', 'file_size', 'notes', 'created_at', 'updated_at',
  ],
  flashcards: [
    'id', 'user_id', 'subject_id', 'deck_name', 'category', 'front_text',
    'back_text', 'confidence_level', 'leitner_box', 'review_count',
    'last_reviewed_at', 'next_review_at', 'created_at', 'updated_at',
  ],
  legal_maxims: [
    'id', 'user_id', 'subject_id', 'maxim', 'meaning', 'source', 'notes',
    'created_at', 'updated_at',
  ],
  bar_questions: [
    'id', 'user_id', 'subject_id', 'question_text', 'preferred_answer',
    'question_type', 'difficulty', 'notes', 'created_at', 'updated_at',
  ],
};

/**
 * Embedded relations used by select('*, child_table(*), parent(col)') queries.
 * Child: one-to-many (childTable.fk → parent.id).
 * Parent: many-to-one (parentTable via this table's fk column).
 */
export const EMBEDDED_RELATIONS = {
  case_digests: {
    case_digest_issues: { childTable: 'case_digest_issues', fk: 'case_digest_id' },
    case_digest_authorities: { childTable: 'case_digest_authorities', fk: 'case_digest_id' },
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
  case_digest_authorities: {
    case_digests: { parentTable: 'case_digests', fk: 'case_digest_id', embed: 'case_digests' },
    legal_citations: { parentTable: 'legal_citations', fk: 'legal_citation_id', embed: 'legal_citations' },
  },
  study_tasks: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
  examinations: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
  study_notes: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
    case_digests: { parentTable: 'case_digests', fk: 'case_digest_id', embed: 'case_digests' },
  },
  legal_citations: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
  flashcards: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
  legal_maxims: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
  study_documents: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
  bar_questions: {
    subjects: { parentTable: 'subjects', fk: 'subject_id', embed: 'subjects' },
  },
};

export const uuid = () => crypto.randomUUID();

export function serializeRow(table, row) {
  if (!row) return row;
  const out = { ...row };
  for (const col of JSON_COLUMNS[table] || []) {
    if (out[col] != null) {
      try {
        out[col] = typeof out[col] === 'string' ? JSON.parse(out[col]) : out[col];
      } catch {
        /* keep raw */
      }
      // Legacy DB default for tags was '{}' (object) but the app expects arrays.
      if (col === 'tags' && !Array.isArray(out[col])) out[col] = [];
    }
    if (out[col] == null && col === 'tags') out[col] = [];
  }
  for (const col of BOOL_COLUMNS[table] || []) {
    if (out[col] != null) out[col] = !!out[col];
  }
  return out;
}

export function deserializeRow(table, input) {
  const out = { ...input };
  for (const col of JSON_COLUMNS[table] || []) {
    if (col in out && out[col] != null && typeof out[col] !== 'string') {
      out[col] = JSON.stringify(out[col]);
    }
  }
  for (const col of BOOL_COLUMNS[table] || []) {
    if (col in out && out[col] != null) out[col] = out[col] ? 1 : 0;
  }
  return out;
}

export function defaultsForInsert(table, payload) {
  const columns = new Set(TABLE_COLUMNS[table] || []);
  const row = deserializeRow(table, payload);
  // Drop fields that don't exist in the schema (PostgREST rejects extra
  // columns; pruning keeps the API forgiving to frontend evolution).
  for (const key of Object.keys(row)) {
    if (!columns.has(key)) delete row[key];
  }
  // Never trust client-supplied identity/timestamps (prevents PK squatting, forged dates, oracle-DoS).
  // profiles.id is the user id (FK to users) — stripForbiddenFields sets it to req.user.id;
  // overwriting it here with a random UUID would violate the FK and always fail.
  if (columns.has('id') && table !== 'profiles') row.id = uuid();
  if (columns.has('created_at')) row.created_at = now();
  if (columns.has('updated_at')) row.updated_at = now();
  return row;
}

export { now };