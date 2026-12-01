// check-db.js
const {db} = require('./server/db.js');
const rows = db.prepare('SELECT name FROM sqlite_master WHERE type="table"').all().map(r => r.name);
console.log('tables:', rows.join(', '));
console.log('has bar_questions:', rows.includes('bar_questions'));
try {
  const cols = db.prepare('PRAGMA table_info(bar_questions)').all();
  console.log('bq cols:', cols.map(c => c.name).join(','));
} catch(e) {
  console.log('no bar_questions table:', e.message);
}