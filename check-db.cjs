const {db} = require('./server/db.js');
const r = db.prepare('SELECT name FROM sqlite_master WHERE type="table"').all().map(x=>x.name);
console.log('tables:', r);
console.log('has bq:', r.includes('bar_questions'));
try { const s = db.prepare('PRAGMA table_info(bar_questions)').all(); console.log('bq cols:', s.map(x=>x.name)); } catch(e) { console.log('no bq:', e.message); }