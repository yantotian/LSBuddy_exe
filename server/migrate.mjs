import { db } from './db.js';
console.log('[db] migrations complete');
try { db.close(); } catch (e) { console.error(e); }
process.exit(0);
