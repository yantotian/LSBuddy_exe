const Database = require('better-sqlite3');
const db = new Database('server/data/lexstudious.db', { readonly: true });
const q = (s) => {
  try {
    return db.prepare(s).all();
  } catch (e) {
    return [{ err: e.message }];
  }
};
console.log('users:', JSON.stringify(q('SELECT id, username, role, approval_status FROM users LIMIT 5'), null, 1));
console.log('subjects:', JSON.stringify(q('SELECT id, subject_name FROM subjects LIMIT 10'), null, 1));
console.log('bar_questions total:', JSON.stringify(q('SELECT COUNT(*) c FROM bar_questions')));
console.log('bq by subject:', JSON.stringify(q('SELECT subject_id, COUNT(*) c FROM bar_questions GROUP BY subject_id')));
console.log('roles:', JSON.stringify(q('SELECT id, name, modules FROM roles LIMIT 5')));
