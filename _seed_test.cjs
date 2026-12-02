const Database = require('better-sqlite3');
const path = process.env.DATA_DIR || 'server/data';
const db = new Database(require('node:path').join(path, 'lexstudious.db'));

const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
console.log('users columns:', cols.join(','));
const user = db.prepare('SELECT id FROM users LIMIT 1').get();
if (!user) {
  console.error('no users found');
  process.exit(1);
}
console.log('user id:', user.id);

const now = new Date().toISOString();
const uid = () => crypto.randomUUID();

const subj = db.prepare(
  `INSERT INTO subjects (id, user_id, subject_name, course_code, professor_name, academic_year, semester, description, color_tag, schedule, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`
);
const s1 = uid();
const s2 = uid();
subj.run(s1, user.id, 'Constitutional Law II', 'POL-214', 'Prof. Dela Cruz', '2026-2027', '1st Semester', 'Political law review', '#2A52BE', now, now);
subj.run(s2, user.id, 'Civil Procedure', 'LAW-118', 'Prof. Reyes', '2026-2027', '1st Semester', 'Rules of court', '#2E6F40', now, now);
console.log('subjects:', s1, s2);

const bq = db.prepare(
  `INSERT INTO bar_questions (id, user_id, subject_id, question_text, preferred_answer, question_type, difficulty, notes, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);
const items = [
  ['Define political question and state when courts may not inquire into it.', 'The political question doctrine bars courts from passing on issues committed to a co-equal branch...', 'essay', 'hard', 'Bar 2019'],
  ['What is the writ of amparo?', 'A summary procedure for the protection of constitutional rights...', 'recall', 'medium', null],
  ['Enumerate the grounds for a motion to dismiss.', 'Lack of jurisdiction, failure to state a cause of action, prescription...', 'problem', 'easy', '1997 Rules, Sec. 1'],
  ['Distinguish certiorari from prohibition.', 'Certiorari corrects acts without jurisdiction; prohibition prevents an act...', 'essay', 'medium', null],
  ['Under the Revised Penal Code, what is the felony of homicide?', 'The unlawful killing of another person without any justifying circumstance...', 'recall', 'easy', null],
];
for (const [q, a, t, d, n] of items) {
  bq.run(uid(), user.id, s1, q, a, t, d, n, now, now);
}
console.log('bar questions inserted:', items.length);
console.log('counts:', db.prepare('SELECT subject_id, COUNT(*) c FROM bar_questions GROUP BY subject_id').all());
