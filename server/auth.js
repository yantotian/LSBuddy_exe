/**
 * Own email + password authentication.
 * Replaces Supabase Auth: bcrypt password hashing, stateless JWT sessions.
 */
import express from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, uuid, now } from './db.js';
import os from 'node:os';

const __dirname = (() => { try { return path.dirname(fileURLToPath(import.meta.url)); } catch { return process.cwd(); } })();
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');

// A stable secret so issued tokens survive server restarts.
function getJwtSecret() {
  const envSecret = process.env.JWT_SECRET;
  if (envSecret) {
    if (envSecret.length < 32 || envSecret === 'replace-with-a-long-random-string') {
      throw new Error('JWT_SECRET must be at least 32 characters and not a placeholder.');
    }
    return envSecret;
  }
  const secretFile = path.join(DATA_DIR, '.jwt-secret');
  try {
    const fileSecret = fs.readFileSync(secretFile, 'utf8').trim();
    if (!fileSecret || fileSecret.length < 32) {
      throw new Error('JWT secret file is empty/short. Delete server/data/.jwt-secret and restart to regenerate a strong one.');
    }
    return fileSecret;
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      const secret = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretFile, secret, { mode: 0o600 });
      return secret;
    }
    throw err;
  }
}
const JWT_SECRET = getJwtSecret();
const TOKEN_TTL = '7d';

export function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, {
    expiresIn: TOKEN_TTL,
  });
}

/** Express middleware: attaches req.user when a valid Bearer token is present. */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ message: 'Missing authentication token', code: '401' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!user) {
      return res.status(401).json({ message: 'Session user no longer exists', code: '401' });
    }
    const approval = user.approval_status || 'approved';
    if (approval !== 'approved') {
      return res.status(403).json({ message: 'Account is pending administrator approval', code: '403' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ message: 'Session expired or invalid', code: '401' });
  }
}

/** Super admin check (role = 1 set by server/create-admin.mjs). */
export function isAdmin(user) {
  return !!user && user.role === 1;
}

/** Express middleware for endpoints reachable only by super admins. */
export function requireAdmin(req, res, next) {
  if (!isAdmin(req.user)) {
    return res.status(403).json({
      message: 'This area is restricted to super administrators',
      code: '403',
    });
  }
  next();
}

/** Public user shape (mirrors what the old Supabase client returned). */
export function publicUser(user) {
  let meta = {};
  try {
    meta = JSON.parse(user.raw_user_meta_data || '{}');
  } catch {
    /* ignore */
  }
  return {
    id: user.id,
    email: user.email,
    aud: 'authenticated',
    role: isAdmin(user) ? 'super_admin' : user.is_anonymous ? 'anonymous' : 'authenticated',
    is_super_admin: isAdmin(user),
    app_metadata: { provider: 'lexstudious' },
    user_metadata: meta,
    is_anonymous: !!user.is_anonymous,
    approval_status: user.approval_status || 'approved',
    role_id: user.role_id || null,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

export function sessionFor(user) {
  const token = signToken(user);
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 7 * 24 * 3600,
    expires_at: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
    refresh_token: token,
    user: publicUser(user),
  };
}

function createProfile(userId, { full_name, email, law_school }) {
  const existing = db.prepare('SELECT id FROM profiles WHERE id = ?').get(userId);
  if (existing) return;
  const user = db.prepare('SELECT role, role_id, approval_status FROM users WHERE id = ?').get(userId);
  db.prepare(
    `INSERT INTO profiles (id, full_name, email, law_school, is_super_admin, role_id, approval_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId,
    full_name ?? null,
    email ?? null,
    law_school ?? null,
    user?.role === 1 ? 1 : 0,
    user?.role_id || null,
    user?.approval_status || 'approved',
    now(),
    now()
  );
}

function validatePassword(password) {
  if (typeof password !== 'string') return 'Password must be a string';
  if (password.length < 6) return 'Password must be at least 6 characters';
  if (password.length > 128) return 'Password must be at most 128 characters';
  if (Buffer.byteLength(password) > 72) return 'Password must be at most 72 bytes (bcrypt limit)';
  return null;
}

function isWeakPasswordString(password) {
  return typeof password !== 'string' || Buffer.byteLength(password) > 72 || password.length < 6 || password.length > 128;
}

function createUser({ username, password, meta = {}, anonymous = false, role = 0, approval_status = 'approved', role_id = null }) {
  const hash = anonymous
    ? bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10)
    : bcrypt.hashSync(password, 10);
  const id = uuid();
  const ts = now();
  db.prepare(
    `INSERT INTO users (id, email, password_hash, is_anonymous, role, approval_status, role_id, raw_user_meta_data, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, username, hash, anonymous ? 1 : 0, role, approval_status, role_id, JSON.stringify(meta), ts, ts);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

export function ensureDefaultStudent() {
  try {
    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get('student');
    if (existing) return;
    const studentRole = db.prepare("SELECT id FROM roles WHERE name = 'Student'").get();
    const user = createUser({
      username: 'student',
      password: 'student123',
      meta: { full_name: 'Student' },
      approval_status: 'approved',
      role_id: studentRole?.id || null,
    });
    createProfile(user.id, { full_name: 'Student', email: 'student', law_school: null });
  } catch (err) {
    console.error('[auth] failed to seed default student:', err?.message || err);
  }
}

// Machine-bound, per-release unlock state (stored outside the portable data dir).
function activationFilePath() {
  const base = process.env.LOCALAPPDATA || process.env.HOME || process.env.TEMP || process.cwd();
  return path.join(base, 'LexStudious', 'activation.json');
}
function currentMachineId() {
  try { return `${os.hostname()}|${os.userInfo().username}`; } catch { return 'unknown-machine'; }
}
function currentAppVersion() {
  return String(process.env.LEXSTUDIOUS_APP_VERSION || '0.1.0');
}
function writeActivation(mode = 'full') {
  try {
    const dir = path.dirname(activationFilePath());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(activationFilePath(), JSON.stringify({
      activated: true,
      mode,
      version: currentAppVersion(),
      machineId: currentMachineId(),
      activatedAt: now(),
      expiresAt: mode === 'trial' ? new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString() : null,
    }, null, 2), { mode: 0o600 });
  } catch (e) {
    console.error('[auth] failed to write activation:', e?.message || e);
  }
}

function readActivation() {
  try {
    const raw = fs.readFileSync(activationFilePath(), 'utf8');
    const obj = JSON.parse(raw);
    if (!obj || obj.activated !== true) return { activated: false };
    if (String(obj.version || '') !== currentAppVersion()) return { activated: false };
    if (String(obj.machineId || '') !== currentMachineId()) return { activated: false };
    if (obj.mode === 'trial' && obj.expiresAt && new Date(obj.expiresAt).getTime() < Date.now()) {
      return { activated: false, expired: true };
    }
    return { activated: true, mode: obj.mode || 'full', expiresAt: obj.expiresAt || null };
  } catch {
    return { activated: false };
  }
}

export function isUnlocked() {
  if (process.env.LEXSTUDIOUS_DEFAULT_ACCOUNT === '1' && process.env.NODE_ENV !== 'production') return true;
  // Super admins are always unlocked (handled by caller via role check).
  return readActivation().activated;
}

export const authRouter = express.Router();

const authRouteRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
authRouter.use(authRouteRateLimiter);

authRouter.post('/unlock', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (user?.role === 1) {
    return res.json({ data: { activated: true, mode: 'full' }, error: null });
  }
  const key = String(req.body?.key || '').trim();
  const fullKey = String(process.env.LEXSTUDIOUS_UNLOCK_KEY || '').trim();
  const trialKey = String(process.env.LEXSTUDIOUS_TRIAL_KEY || '').trim();
  if (fullKey && key === fullKey) {
    writeActivation('full');
    return res.json({ data: { activated: true, mode: 'full' }, error: null });
  }
  if (trialKey && key === trialKey) {
    writeActivation('trial');
    return res.json({ data: { activated: true, mode: 'trial', expiresAt: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString() }, error: null });
  }
  return res.status(400).json({ message: 'Invalid secret key', code: '400' });
});

authRouter.get('/activation', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const admin = user?.role === 1;
  if (admin) return res.json({ data: { activated: true, mode: 'full', version: currentAppVersion() }, error: null });
  const state = readActivation();
  res.json({ data: { activated: state.activated, mode: state.mode || null, expiresAt: state.expiresAt || null, expired: !!state.expired, version: currentAppVersion() }, error: null });
});

// POST /api/auth/register  — create account + profile, return a session
authRouter.post('/register', (req, res) => {
  const { username, password, full_name, law_school } = req.body || {};
  const cleanUsername = typeof username === 'string' ? username.trim() : '';
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(cleanUsername)) {
    return res.status(400).json({
      message: 'Username must be 3–30 characters and contain only letters, numbers, dots, underscores, or hyphens',
      code: '400',
    });
  }
  const pwErr = validatePassword(password);
  if (pwErr) {
    return res.status(400).json({ message: pwErr, code: '400' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(cleanUsername);
  if (existing) {
    // Identical response to new accounts to prevent username enumeration.
    return res.status(201).json({
      user: null,
      pending: true,
      message: 'Registration submitted. Awaiting administrator approval before you can sign in.',
    });
  }
  const meta = { full_name: full_name || cleanUsername, ...(law_school ? { law_school } : {}) };
  const studentRole = db.prepare("SELECT id FROM roles WHERE name = 'Student'").get();
  const user = createUser({
    username: cleanUsername,
    password,
    meta,
    approval_status: 'pending',
    role_id: studentRole?.id || null,
  });
  createProfile(user.id, {
    full_name: meta.full_name,
    email: cleanUsername,
    law_school: law_school ?? null,
  });
  res.status(201).json({
    user: null,
    pending: true,
    message: 'Registration submitted. Awaiting administrator approval before you can sign in.',
  });
});

// POST /api/auth/login — sign in with username + password
authRouter.post('/login', (req, res) => {
  const body = req.body || {};
  const identifier = String(body.username ?? body.email ?? '').trim();
  const { password } = body;
  if (!identifier || typeof password !== 'string' || !password) {
    return res.status(400).json({ message: 'Username and password are required', code: '400' });
  }
  // Always run a bcrypt compare (dummy hash for missing users) to reduce timing oracle (M6).
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(identifier);
  const dummyHash = '$2a$10$N9qo8uLOickgx2ZMRZoMyeM.9bLyUfKNxt7eJqD1QSSSSSSSSSSS'; // valid-format dummy
  let ok = false;
  try {
    ok = bcrypt.compareSync(password, (user && user.password_hash) || dummyHash);
  } catch { ok = false; }
  if (!user || !ok) {
    return res.status(400).json({ message: 'Invalid username or password', code: '400' });
  }
  if ((user.approval_status || 'approved') !== 'approved') {
    return res.status(403).json({
      message: 'Your account is pending administrator approval.',
      code: '403',
    });
  }
  res.json({ user: publicUser(user), session: sessionFor(user) });
});

  // PATCH /api/auth/account — signed-in user updates own username/password
authRouter.patch('/account', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ message: 'User not found', code: '404' });
  const { username, password } = req.body || {};
  const updates = [];
  const params = [];
  if (username !== undefined) {
    const clean = typeof username === 'string' ? username.trim() : '';
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(clean)) {
      return res.status(400).json({ message: 'Username must be 3–30 characters', code: '400' });
    }
    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id <> ?').get(clean, user.id);
    if (existing) {
      return res.status(400).json({ message: 'That username is already taken', code: '400' });
    }
    updates.push('email = ?');
    params.push(clean);
  }
  if (password !== undefined && password !== '') {
    const pwErr = validatePassword(password);
    if (pwErr) return res.status(400).json({ message: pwErr, code: '400' });
    updates.push('password_hash = ?');
    params.push(bcrypt.hashSync(password, 10));
  }
  if (updates.length === 0) {
    return res.status(400).json({ message: 'No changes provided', code: '400' });
  }
  updates.push('updated_at = ?');
  params.push(now());
  params.push(user.id);
  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  if (username !== undefined) {
    const clean = String(username).trim();
    db.prepare('UPDATE profiles SET email = ?, updated_at = ? WHERE id = ?').run(clean, now(), user.id);
  }
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  res.json({ user: publicUser(updated), error: null });
});

// GET /api/auth/me — resolve a Bearer token to a user (session validation)
// Uses requireAuth so the approval gate is enforced identically to all other routes.
authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// ---------------------------------------------------------------------------
// Super-admin-only user administration
// ---------------------------------------------------------------------------

// GET /api/auth/users — directory with per-user data statistics
authRouter.get('/users', requireAuth, requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.role, u.is_anonymous, u.created_at, u.approval_status, u.role_id,
              p.full_name, p.law_school,
              r.name AS role_name,
              (SELECT COUNT(*) FROM subjects WHERE user_id = u.id) AS subjects_count,
              (SELECT COUNT(*) FROM case_digests WHERE user_id = u.id) AS digests_count,
              (SELECT COUNT(*) FROM study_notes WHERE user_id = u.id) AS notes_count,
              (SELECT COUNT(*) FROM study_documents WHERE user_id = u.id) AS documents_count,
              (SELECT COUNT(*) FROM flashcards WHERE user_id = u.id) AS flashcards_count,
              (SELECT COUNT(*) FROM study_tasks WHERE user_id = u.id) AS tasks_count
       FROM users u
       LEFT JOIN profiles p ON p.id = u.id
       LEFT JOIN roles r ON r.id = u.role_id
       ORDER BY u.created_at ASC`
    )
    .all();
  res.json({ data: rows, error: null });
});

// PATCH /api/auth/users/:id — approve/reject, assign role, promote/demote
authRouter.patch('/users/:id', requireAuth, requireAdmin, (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) {
    return res.status(404).json({ message: 'User not found', code: '404' });
  }
  if (target.id === req.user.id) {
    // self: only allow approval_status? keep simple: block role changes on self
    if (req.body?.role !== undefined || req.body?.role_id !== undefined) {
      return res.status(400).json({ message: 'You cannot change your own administrative role', code: '400' });
    }
  }

  const updates = [];
  const params = [];
  if (req.body?.approval_status !== undefined) {
    if (!['pending', 'approved', 'rejected'].includes(req.body.approval_status)) {
      return res.status(400).json({ message: 'Invalid approval_status', code: '400' });
    }
    if (target.id === req.user.id) {
      return res.status(400).json({ message: 'You cannot change your own approval status', code: '400' });
    }
    updates.push('approval_status = ?');
    params.push(String(req.body.approval_status));
  }
  if (req.body?.role_id !== undefined) {
    if (req.body.role_id) {
      const roleExists = db.prepare('SELECT id FROM roles WHERE id = ?').get(req.body.role_id);
      if (!roleExists) {
        return res.status(400).json({ message: 'Role does not exist', code: '400' });
      }
    }
    updates.push('role_id = ?');
    params.push(req.body.role_id || null);
  }
  if (req.body?.role !== undefined) {
    const role = req.body.role === 1 || req.body.role === 'super_admin' ? 1 : 0;
    updates.push('role = ?');
    params.push(role);
  }
  if (updates.length === 0) {
    return res.status(400).json({ message: 'No updates provided', code: '400' });
  }
  updates.push('updated_at = ?');
  params.push(now());
  params.push(target.id);
  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id);

  // Keep profiles.is_super_admin / role_id / approval_status aligned with users.
  const superRole = db.prepare("SELECT id FROM roles WHERE name = 'Super Administrator'").get();
  const isSuper = updated.role === 1;
  const profileRoleId = updated.role_id || (isSuper ? superRole?.id || null : null);
  const profileExists = db.prepare('SELECT id FROM profiles WHERE id = ?').get(updated.id);
  if (profileExists) {
    db.prepare(
      `UPDATE profiles SET is_super_admin = ?, role_id = COALESCE(?, role_id),
        approval_status = COALESCE(?, approval_status), updated_at = ? WHERE id = ?`
    ).run(isSuper ? 1 : 0, profileRoleId || null, req.body?.approval_status ?? null, now(), updated.id);
  } else {
    let meta = {};
    try { meta = JSON.parse(updated.raw_user_meta_data || '{}'); } catch { /* ignore */ }
    db.prepare(
      `INSERT INTO profiles (id, full_name, email, is_super_admin, role_id, approval_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      updated.id,
      meta.full_name || null,
      updated.email,
      isSuper ? 1 : 0,
      profileRoleId || null,
      req.body?.approval_status || updated.approval_status || 'approved',
      now(),
      now()
    );
  }

  res.json({ data: publicUser(updated), error: null });
});

// POST /api/auth/users — super admin creates a user (auto-approved)
authRouter.post('/users', requireAuth, requireAdmin, (req, res) => {
  const { username, password, full_name, law_school, role_id, role } = req.body || {};
  const cleanUsername = typeof username === 'string' ? username.trim() : '';
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(cleanUsername)) {
    return res.status(400).json({ message: 'Username must be 3–30 characters', code: '400' });
  }
  const pwErr2 = validatePassword(password);
  if (pwErr2) {
    return res.status(400).json({ message: pwErr2, code: '400' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(cleanUsername);
  if (existing) {
    return res.status(400).json({ message: 'An account with this username already exists', code: '400' });
  }
  const meta = { full_name: full_name || cleanUsername, ...(law_school ? { law_school } : {}) };
  const isSuper = role === 1 || role === 'super_admin';
  const user = createUser({
    username: cleanUsername,
    password,
    meta,
    role: isSuper ? 1 : 0,
    approval_status: 'approved',
    role_id: role_id || null,
  });
  createProfile(user.id, { full_name: meta.full_name, email: cleanUsername, law_school: law_school ?? null });
  res.status(201).json({ data: publicUser(user), error: null });
});

// DELETE /api/auth/users/:id — removes the user and all their data (SQL cascade)
authRouter.delete('/users/:id', requireAuth, requireAdmin, (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) {
    return res.status(404).json({ message: 'User not found', code: '404' });
  }
  if (target.id === req.user.id) {
    return res.status(400).json({ message: 'You cannot delete your own account', code: '400' });
  }
  if (target.role === 1) {
    const adminCount = db.prepare('SELECT COUNT(*) AS n FROM users WHERE role = 1').get().n;
    if (adminCount <= 1) {
      return res.status(400).json({ message: 'Cannot delete the last super admin', code: '400' });
    }
  }
  // Best-effort remove the user's uploaded files (M13)
  try {
    const files = db.prepare('SELECT bucket_id, name FROM storage_objects WHERE user_id = ?').all(target.id);
    for (const f of files) {
      const seg = String(f.name).split(/[/\\]/).filter((s) => s && s !== '.' && s !== '..');
      const abs = path.resolve(path.join(DATA_DIR, 'uploads', f.bucket_id, ...seg));
      const root = path.resolve(path.join(DATA_DIR, 'uploads', f.bucket_id));
      if (abs.startsWith(root + path.sep)) {
        try { fs.rmSync(abs, { force: true }); } catch { /* best effort */ }
      }
    }
  } catch { /* best effort */ }
  db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
  res.json({ data: { deleted: target.id }, error: null });
});

// ---------------------------------------------------------------------------
// Roles & permissions (super admin)
// ---------------------------------------------------------------------------
const MODULE_LIST = [
  'dashboard', 'subjects', 'digests', 'flashcards', 'recitation', 'notes',
  'tasks', 'exams', 'library', 'citations', 'knowledge', 'bar_questions',
  'settings', 'admin', 'roles',
];

authRouter.get('/roles', requireAuth, requireAdmin, (_req, res) => {
  const roles = db.prepare('SELECT * FROM roles ORDER BY name ASC').all();
  const perms = db.prepare('SELECT role_id, module FROM role_permissions').all();
  const byRole = {};
  for (const p of perms) (byRole[p.role_id] ||= []).push(p.module);
  res.json({
    data: roles.map((r) => ({
      ...r,
      is_system: !!r.is_system,
      modules: byRole[r.id] || [],
    })),
    error: null,
  });
});

authRouter.post('/roles', requireAuth, requireAdmin, (req, res) => {
  const { name, description, modules } = req.body || {};
  const clean = String(name || '').trim();
  if (!clean) return res.status(400).json({ message: 'Role name is required', code: '400' });
  const existing = db.prepare('SELECT id FROM roles WHERE lower(name) = lower(?)').get(clean);
  if (existing) return res.status(400).json({ message: 'A role with this name already exists', code: '400' });
  const id = uuid();
  const ts = now();
  db.prepare('INSERT INTO roles (id, name, description, is_system, created_at, updated_at) VALUES (?,?,?,?,?,?)')
    .run(id, clean, description || null, 0, ts, ts);
  const mods = Array.isArray(modules) ? modules : [];
  const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, module) VALUES (?,?)');
  const tx = db.transaction(() => {
    for (const m of mods) if (MODULE_LIST.includes(m)) ins.run(id, m);
  });
  tx();
  res.status(201).json({ data: { id, name: clean, description: description || null, is_system: 0, modules: mods }, error: null });
});

authRouter.patch('/roles/:id', requireAuth, requireAdmin, (req, res) => {
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(req.params.id);
  if (!role) return res.status(404).json({ message: 'Role not found', code: '404' });
  const { name, description, modules } = req.body || {};
  const updates = [];
  const params = [];
  if (name !== undefined) { updates.push('name = ?'); params.push(String(name).trim()); }
  if (description !== undefined) { updates.push('description = ?'); params.push(description || null); }
  if (updates.length) {
    updates.push('updated_at = ?'); params.push(now()); params.push(role.id);
    db.prepare(`UPDATE roles SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }
  if (Array.isArray(modules)) {
    db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(role.id);
    const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, module) VALUES (?,?)');
    const tx = db.transaction(() => {
      for (const m of modules) if (MODULE_LIST.includes(m)) ins.run(role.id, m);
    });
    tx();
  }
  const updated = db.prepare('SELECT * FROM roles WHERE id = ?').get(role.id);
  const mods = db.prepare('SELECT module FROM role_permissions WHERE role_id = ?').all(role.id).map((r) => r.module);
  res.json({ data: { ...updated, modules: mods }, error: null });
});

authRouter.delete('/roles/:id', requireAuth, requireAdmin, (req, res) => {
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(req.params.id);
  if (!role) return res.status(404).json({ message: 'Role not found', code: '404' });
  if (role.is_system) return res.status(400).json({ message: 'System roles cannot be deleted', code: '400' });
  // reassign users to Student role
  const student = db.prepare("SELECT id FROM roles WHERE name = 'Student'").get();
  if (student) db.prepare('UPDATE users SET role_id = ? WHERE role_id = ?').run(student.id, role.id);
  db.prepare('DELETE FROM roles WHERE id = ?').run(role.id);
  res.json({ data: { deleted: role.id }, error: null });
});

// Current user's allowed modules
authRouter.get('/permissions', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (user?.role === 1) {
    return res.json({ data: { role_id: user.role_id, modules: MODULE_LIST }, error: null });
  }
  if (!user?.role_id) {
    return res.json({ data: { role_id: null, modules: [] }, error: null });
  }
  const mods = db.prepare('SELECT module FROM role_permissions WHERE role_id = ?').all(user.role_id).map((r) => r.module);
  const role = db.prepare('SELECT name FROM roles WHERE id = ?').get(user.role_id);
  res.json({ data: { role_id: user.role_id, role_name: role?.name, modules: mods }, error: null });
});

// POST /api/auth/logout — stateless JWTs are simply dropped client-side
authRouter.post('/logout', (_req, res) => {
  res.json({ success: true });
});
