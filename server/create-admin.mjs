/**
 * Creates or upgrades a super administrator account.
 *
 *   node server/create-admin.mjs <username> <password> [full name]
 *   node server/create-admin.mjs admin "S3cure!Pass" "System Administrator"
 */
import bcrypt from 'bcryptjs';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { db, now } from './db.js';

const [usernameArg, passwordArg, nameArg] = process.argv.slice(2);

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (a) => {
      rl.close();
      resolve(a);
    })
  );
}

async function main() {
  let username = (usernameArg || '').trim();
  let password = passwordArg;
  const fullName = nameArg;

  if (!username) username = (await ask('Username of the super admin: ')).trim();
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
    console.error('Username must be 3–30 characters and contain only letters, numbers, dots, underscores, or hyphens.');
    process.exit(1);
  }
  if (!password) password = await ask('Password (6+ characters): ');
  if (!password || password.length < 6) {
    console.error('Password must be at least 6 characters.');
    process.exit(1);
  }
  // bcrypt silently truncates at 72 bytes — distinct passwords would collide.
  if (Buffer.byteLength(password, 'utf8') > 72) {
    console.error('Password must be 72 bytes or fewer (bcrypt limit).');
    process.exit(1);
  }

  const existing = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(username);
  if (existing) {
    db.prepare('UPDATE users SET role = 1, approval_status = \'approved\', password_hash = ?, updated_at = ? WHERE id = ?').run(
      bcrypt.hashSync(password, 10),
      now(),
      existing.id
    );
    const prof = db.prepare('SELECT id FROM profiles WHERE id = ?').get(existing.id);
    if (prof) {
      db.prepare('UPDATE profiles SET full_name = ?, email = ?, is_super_admin = 1, approval_status = ?, updated_at = ? WHERE id = ?').run(
        fullName || 'Super Administrator',
        username,
        'approved',
        now(),
        existing.id
      );
    } else {
      db.prepare(
        `INSERT INTO profiles (id, full_name, email, is_super_admin, approval_status, created_at, updated_at) VALUES (?, ?, ?, 1, 'approved', ?, ?)`
      ).run(existing.id, fullName || 'Super Administrator', username, now(), now());
    }
    console.log(`Existing account "${username}" was upgraded to SUPER ADMIN (password reset).`);
  } else {
    const meta = { full_name: fullName || 'Super Administrator' };
    const id = crypto.randomUUID();
    const ts = now();
    db.prepare(
      `INSERT INTO users (id, email, password_hash, is_anonymous, role, approval_status, raw_user_meta_data, created_at, updated_at)
       VALUES (?, ?, ?, 0, 1, 'approved', ?, ?, ?)`
    ).run(id, username, bcrypt.hashSync(password, 10), JSON.stringify(meta), ts, ts);
    db.prepare(
      `INSERT INTO profiles (id, full_name, email, is_super_admin, approval_status, created_at, updated_at) VALUES (?, ?, ?, 1, 'approved', ?, ?)`
    ).run(id, fullName || 'Super Administrator', username, ts, ts);
    console.log(`Super admin account created: ${username}`);
  }
  console.log('Log in with these credentials — the "Administration" module appears automatically.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
