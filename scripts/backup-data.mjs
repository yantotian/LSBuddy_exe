import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, 'server', 'data');
const backupDir = path.join(dataDir, 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.join(backupDir, `lexstudious-${stamp}.db`);
const db = new Database(path.join(dataDir, 'lexstudious.db'), { readonly: true });
await db.backup(destination);
db.close();
console.log(`Backup written to ${destination}`);
