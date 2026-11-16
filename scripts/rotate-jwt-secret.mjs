import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const secretFile = path.join(root, 'server', 'data', '.jwt-secret');
const backupFile = `${secretFile}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;

if (fs.existsSync(secretFile)) fs.copyFileSync(secretFile, backupFile);
fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
console.log(`JWT secret rotated. Previous secret backed up to ${backupFile}`);
console.log('Restart the server to invalidate existing sessions.');
