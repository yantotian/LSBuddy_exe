/**
 * Supabase-compatible REST/RPC surface served from the local SQLite backend.
 *
 * Allows the existing @supabase/supabase-js client (still pointed at the hosted
 * project for GitHub Pages) to talk to this server when VITE_SUPABASE_URL is
 * the app origin — without changing the hosted Supabase project.
 *
 *   POST /auth/v1/token?grant_type=password   → local JWT session
 *   POST /auth/v1/signup                      → pending registration
 *   GET  /auth/v1/user                        → session user
 *   PATCH/PUT /auth/v1/user                   → update username/password
 *   POST /auth/v1/logout                      → client-side drop
 *   GET  /auth/v1/user/permissions            → role modules
 *   POST /rest/v1/rpc/:fn                     → RPC (dashboard/admin)
 *   GET/POST/DELETE /roles                    → role directory (via /api mirror)
 *
 * Native routes under /api/* remain unchanged for the local-only client path.
 */
import express from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { db, now, uuid } from './db.js';
import { requireAuth, publicUser, sessionFor, isAdmin } from './auth.js';
import { functionsRouter } from './functions.js';
import { tablesRouter } from './routes.js';
import { storageRouter } from './storage.js';

export const supabaseCompatRouter = express.Router();

const MODULE_LIST = [
  'dashboard', 'subjects', 'digests', 'flashcards', 'recitation', 'notes',
  'tasks', 'exams', 'library', 'citations', 'knowledge', 'bar_questions',
  'settings', 'admin', 'roles',
];

const compatRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
supabaseCompatRouter.use(compatRateLimiter);

function fail(res, status, message, code = String(status)) {
  res.status(status).json({ code, msg: message, error_code: code, message });
}

function bearerUser(req, res, next) {
  // Reuse requireAuth but never fall through on failure (it already sends 401).
  requireAuth(req, res, next);
}

// ---------------------------------------------------------------------------
// Auth (GoTrue-shaped)
// ---------------------------------------------------------------------------

function readPasswordBody(req) {
  // supabase-js posts application/json; accept urlencoded too.
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { /* fallthrough */ }
  }
  return {};
}

supabaseCompatRouter.post(
  '/auth/v1/token',
  express.json({ limit: '1mb' }),
  (req, res) => {
    const grant = String(req.query.grant_type || 'password');
    const body = readPasswordBody(req);
    if (grant !== 'password') {
      return fail(res, 400, `Unsupported grant_type "${grant}"`, 'invalid_grant');
    }
    const identifier = String(body.email ?? body.username ?? '').trim();
    const password = body.password;
    if (!identifier || typeof password !== 'string' || !password) {
      return fail(res, 400, 'email and password are required', 'invalid_credentials');
    }
    const user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(identifier);
    // Always compare (dummy hash for missing users) to reduce timing oracle.
    const dummyHash = '$2a$10$N9qo8uLOickgx2ZMRZoMyeM.9bLyUfKNxt7eJqD1QSSSSSSSSSSS';
    let bcryptOk = false;
    try {
      bcryptOk = bcrypt.compareSync(password, (user && user.password_hash) || dummyHash);
    } catch {
      bcryptOk = false;
    }
    if (!user || !bcryptOk) {
      return fail(res, 400, 'Invalid username or password', 'invalid_credentials');
    }
    if ((user.approval_status || 'approved') !== 'approved') {
      return fail(res, 403, 'Your account is pending administrator approval.', 'user_not_approved');
    }
    res.json(sessionFor(user));
  }
);

supabaseCompatRouter.post(
  '/auth/v1/signup',
  express.json({ limit: '1mb' }),
  (req, res) => {
    const body = readPasswordBody(req);
    const rawEmail = String(body.email || '').trim();
    const password = body.password;
    const meta = (body.data && typeof body.data === 'object') ? body.data : {};
    const identifier = rawEmail.includes('@') ? rawEmail : rawEmail;
    if (!identifier || typeof password !== 'string') {
      return fail(res, 400, 'Email and password are required', 'validation_failed');
    }
    const pwErr = validatePasswordLocal(password);
    if (pwErr) return fail(res, 400, pwErr, 'validation_failed');
    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(identifier);
    if (existing) {
      // Same response as new accounts (no enumeration).
      return res.status(200).json({ user: null, session: null });
    }
    const id = uuid();
    const studentRole = db.prepare("SELECT id FROM roles WHERE name = 'Student'").get();
    const username = identifier;
    const full_name = meta.full_name || username;
    const law_school = meta.law_school || null;
    // approval_status lives on users (local schema); profiles mirrors display fields only.
    db.prepare(
      `INSERT INTO users (id, email, password_hash, is_anonymous, role, approval_status, role_id, raw_user_meta_data, created_at, updated_at)
       VALUES (?, ?, ?, 0, 0, 'pending', ?, ?, ?, ?)`
    ).run(
      id,
      identifier,
      bcrypt.hashSync(password, 10),
      studentRole?.id || null,
      JSON.stringify({ username, full_name, law_school, email: identifier }),
      now(),
      now()
    );
    db.prepare(
      `INSERT OR IGNORE INTO profiles (id, full_name, email, law_school, is_super_admin, role_id, approval_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, 'pending', ?, ?)`
    ).run(id, full_name, username, law_school, studentRole?.id || null, now(), now());
    res.status(200).json({ user: null, session: null });
  }
);

supabaseCompatRouter.get('/auth/v1/user', bearerUser, (req, res) => {
  res.json(publicUser(req.user));
});

function validatePasswordLocal(password) {
  if (typeof password !== 'string') return 'Password must be a string';
  if (password.length < 6) return 'Password must be at least 6 characters';
  if (password.length > 128) return 'Password must be at most 128 characters';
  if (Buffer.byteLength(password) > 72) return 'Password must be at most 72 bytes (bcrypt limit)';
  return null;
}

function handleUserUpdate(req, res) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return fail(res, 404, 'User not found');
  const body = readPasswordBody(req);
  const updates = [];
  const params = [];
  if (body.email !== undefined) {
    const clean = String(body.email).trim();
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(clean) && !clean.includes('@')) {
      return fail(res, 400, 'Username must be 3–30 characters', 'validation_failed');
    }
    const taken = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id <> ?').get(clean, user.id);
    if (taken) return fail(res, 400, 'That username is already taken', 'validation_failed');
    updates.push('email = ?');
    params.push(clean);
  }
  if (body.password !== undefined && body.password !== '') {
    const pwErr = validatePasswordLocal(body.password);
    if (pwErr) return fail(res, 400, pwErr, 'validation_failed');
    updates.push('password_hash = ?');
    params.push(bcrypt.hashSync(body.password, 10));
  }
  if (updates.length === 0) return fail(res, 400, 'No changes provided', 'validation_failed');
  updates.push('updated_at = ?');
  params.push(now());
  params.push(user.id);
  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  res.json(publicUser(updated));
}

supabaseCompatRouter.patch('/auth/v1/user', express.json({ limit: '1mb' }), bearerUser, handleUserUpdate);
supabaseCompatRouter.put('/auth/v1/user', express.json({ limit: '1mb' }), bearerUser, handleUserUpdate);

supabaseCompatRouter.post('/auth/v1/logout', (_req, res) => {
  res.status(204).end();
});

supabaseCompatRouter.get('/auth/v1/user/permissions', bearerUser, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (user?.role === 1) {
    return res.json({ role_id: 'super-admin', role_name: 'Super Administrator', modules: MODULE_LIST });
  }
  if (!user?.role_id) {
    return res.json({ role_id: null, role_name: null, modules: [] });
  }
  const mods = db.prepare('SELECT module FROM role_permissions WHERE role_id = ?').all(user.role_id).map((r) => r.module);
  const role = db.prepare('SELECT name FROM roles WHERE id = ?').get(user.role_id);
  res.json({ role_id: user.role_id, role_name: role?.name || null, modules: mods });
});

// ---------------------------------------------------------------------------
// RPC (PostgREST /rest/v1/rpc/:fn)
// ---------------------------------------------------------------------------

function requireAdminFlag(req, res) {
  if (!isAdmin(req.user)) {
    fail(res, 403, 'Forbidden', 'forbidden');
    return false;
  }
  return true;
}

function adminListUsers() {
  return db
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
    .all()
    .map((row) => ({
      ...row,
      email: row.email,
      is_anonymous: !!row.is_anonymous,
      role: Number(row.role) || 0,
      subjects_count: Number(row.subjects_count) || 0,
      digests_count: Number(row.digests_count) || 0,
      notes_count: Number(row.notes_count) || 0,
      documents_count: Number(row.documents_count) || 0,
      flashcards_count: Number(row.flashcards_count) || 0,
      tasks_count: Number(row.tasks_count) || 0,
    }));
}

function dashboardStats(userId) {
  const one = (sql, ...args) => Number(db.prepare(sql).get(...args)?.n || 0);
  return {
    notes_count: one('SELECT COUNT(*) AS n FROM study_notes WHERE user_id = ?', userId),
    citations_count: one('SELECT COUNT(*) AS n FROM legal_citations WHERE user_id = ?', userId),
    digests_count: one('SELECT COUNT(*) AS n FROM case_digests WHERE user_id = ?', userId),
    tasks_count: one('SELECT COUNT(*) AS n FROM study_tasks WHERE user_id = ?', userId),
    completed_tasks_count: one(
      "SELECT COUNT(*) AS n FROM study_tasks WHERE user_id = ? AND status = 'completed'",
      userId
    ),
  };
}

function handleRpc(req, res) {
  const name = String(req.params.fn || '');
  const body = (req.body && typeof req.body === 'object') ? req.body : {};

  if (name === 'get_dashboard_stats') {
    return res.json(dashboardStats(req.user.id));
  }

  if (name === 'get_user_permissions') {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (user?.role === 1) {
      return res.json({ role_id: 'super-admin', role_name: 'Super Administrator', modules: MODULE_LIST });
    }
    if (!user?.role_id) return res.json({ role_id: null, role_name: null, modules: [] });
    const mods = db.prepare('SELECT module FROM role_permissions WHERE role_id = ?').all(user.role_id).map((r) => r.module);
    const role = db.prepare('SELECT name FROM roles WHERE id = ?').get(user.role_id);
    return res.json({ role_id: user.role_id, role_name: role?.name || null, modules: mods });
  }

  if (name === 'admin_list_users') {
    if (!requireAdminFlag(req, res)) return;
    return res.json(adminListUsers());
  }

  if (name === 'admin_create_user') {
    if (!requireAdminFlag(req, res)) return;
    const username = String(body.p_username ?? body.username ?? '').trim();
    const password = body.p_password ?? body.password;
    const full_name = body.p_full_name ?? body.full_name ?? null;
    const role_id = body.p_role_id ?? body.role_id ?? null;
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
      return fail(res, 400, 'Username must be 3–30 characters', 'validation_failed');
    }
    const pwErr = validatePasswordLocal(password);
    if (pwErr) return fail(res, 400, pwErr, 'validation_failed');
    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(username);
    if (existing) return fail(res, 400, 'An account with this username already exists', 'validation_failed');
    const id = uuid();
    const studentRole = db.prepare("SELECT id FROM roles WHERE name = 'Student'").get();
    const metaName = full_name || username;
    db.prepare(
      `INSERT INTO users (id, email, password_hash, is_anonymous, role, approval_status, role_id, raw_user_meta_data, created_at, updated_at)
       VALUES (?, ?, ?, 0, 0, 'approved', ?, ?, ?, ?)`
    ).run(
      id,
      username,
      bcrypt.hashSync(password, 10),
      role_id || studentRole?.id || null,
      JSON.stringify({ username, full_name: metaName, email: username }),
      now(),
      now()
    );
    db.prepare(
      `INSERT OR IGNORE INTO profiles (id, full_name, email, is_super_admin, role_id, approval_status, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      id,
      metaName,
      username,
      role_id || studentRole?.id || null,
      'approved',
      now(),
      now()
    );
    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    return res.status(201).json(publicUser(created));
  }

  if (name === 'admin_update_user') {
    if (!requireAdminFlag(req, res)) return;
    const userId = String(body.p_user_id ?? body.user_id ?? '');
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!target) return fail(res, 404, 'User not found');
    if (target.id === req.user.id) {
      if (
        body.p_role !== undefined || body.p_role_id !== undefined ||
        body.p_approval_status !== undefined || body.role !== undefined ||
        body.role_id !== undefined || body.approval_status !== undefined
      ) {
        return fail(res, 400, 'You cannot change your own role or approval status', 'validation_failed');
      }
    }
    const pRole = body.p_role !== undefined ? body.p_role : body.role;
    const pRoleId = body.p_role_id !== undefined ? body.p_role_id : body.role_id;
    const pApproval = body.p_approval_status !== undefined ? body.p_approval_status : body.approval_status;
    const updates = [];
    const params = [];
    if (pRole !== undefined && pRole !== null) {
      updates.push('role = ?');
      params.push(pRole === 1 || pRole === 'super_admin' ? 1 : 0);
    }
    if (pRoleId !== undefined) {
      updates.push('role_id = ?');
      params.push(pRoleId || null);
    }
    if (pApproval !== undefined && pApproval !== null) {
      if (!['pending', 'approved', 'rejected'].includes(String(pApproval))) {
        return fail(res, 400, 'Invalid approval_status', 'validation_failed');
      }
      updates.push('approval_status = ?');
      params.push(String(pApproval));
    }
    if (updates.length === 0) return fail(res, 400, 'No updates provided', 'validation_failed');
    updates.push('updated_at = ?');
    params.push(now());
    params.push(target.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id);

    // Keep profiles in sync (mirrors hosted admin_update_user / Postgres).
    const superRoleId = db.prepare("SELECT id FROM roles WHERE name = 'Super Administrator'").get()?.id || null;
    const isSuper = updated.role === 1;
    const profileRoleId = updated.role_id || (isSuper ? superRoleId : null);
    const profileExists = db.prepare('SELECT id FROM profiles WHERE id = ?').get(updated.id);
    if (profileExists) {
      db.prepare(
        `UPDATE profiles SET is_super_admin = ?, role_id = COALESCE(?, role_id),
          approval_status = COALESCE(?, approval_status), updated_at = ? WHERE id = ?`
      ).run(isSuper ? 1 : 0, profileRoleId || null, pApproval ?? null, now(), updated.id);
    } else {
      db.prepare(
        `INSERT INTO profiles (id, full_name, email, is_super_admin, role_id, approval_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        updated.id,
        updated.raw_user_meta_data ? (JSON.parse(updated.raw_user_meta_data || '{}').full_name || null) : null,
        updated.email,
        isSuper ? 1 : 0,
        profileRoleId || null,
        pApproval || updated.approval_status || 'approved',
        now(),
        now()
      );
    }

    return res.json({ id: updated.id, role: updated.role, role_id: updated.role_id, approval_status: updated.approval_status });
  }

  if (name === 'admin_delete_user') {
    if (!requireAdminFlag(req, res)) return;
    const userId = String(body.p_user_id ?? body.user_id ?? '');
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!target) return fail(res, 404, 'User not found');
    if (target.id === req.user.id) {
      return fail(res, 400, 'You cannot delete your own account', 'validation_failed');
    }
    if (target.role === 1) {
      const adminCount = db.prepare('SELECT COUNT(*) AS n FROM users WHERE role = 1').get().n;
      if (adminCount <= 1) return fail(res, 400, 'Cannot delete the last super admin', 'validation_failed');
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return res.json({ deleted: target.id });
  }

  fail(res, 404, `Function ${name} not found`, 'not_found');
}

supabaseCompatRouter.post(
  '/rest/v1/rpc/:fn',
  express.json({ limit: '1mb' }),
  bearerUser,
  handleRpc
);

// ---------------------------------------------------------------------------
// Roles directory (auth.listRoles / createRole / … use client.from('roles'))
// Prefer the native /api/roles handlers when already authenticated as admin.
// ---------------------------------------------------------------------------

function serializeRole(role, modules) {
  return {
    ...role,
    is_system: !!role.is_system,
    modules: modules || [],
  };
}

supabaseCompatRouter.get('/roles', bearerUser, (req, res) => {
  if (!requireAdminFlag(req, res)) return;
  const roles = db.prepare('SELECT * FROM roles ORDER BY name ASC').all();
  const perms = db.prepare('SELECT role_id, module FROM role_permissions').all();
  const byRole = {};
  for (const p of perms) (byRole[p.role_id] ||= []).push(p.module);
  res.json(roles.map((r) => serializeRole(r, byRole[r.id] || [])));
});

supabaseCompatRouter.post('/roles', express.json({ limit: '1mb' }), bearerUser, (req, res) => {
  if (!requireAdminFlag(req, res)) return;
  const { name, description, modules } = req.body || {};
  const clean = String(name || '').trim();
  if (!clean) return fail(res, 400, 'Role name is required', 'validation_failed');
  const existing = db.prepare('SELECT id FROM roles WHERE lower(name) = lower(?)').get(clean);
  if (existing) return fail(res, 400, 'A role with this name already exists', 'validation_failed');
  const id = uuid();
  db.prepare('INSERT INTO roles (id, name, description, is_system, created_at, updated_at) VALUES (?,?,?,?,?,?)')
    .run(id, clean, description || null, 0, now(), now());
  const mods = Array.isArray(modules) ? modules : [];
  const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, module) VALUES (?,?)');
  const tx = db.transaction(() => {
    for (const m of mods) if (MODULE_LIST.includes(m)) ins.run(id, m);
  });
  tx();
  res.status(201).json(serializeRole(db.prepare('SELECT * FROM roles WHERE id = ?').get(id), mods.filter((m) => MODULE_LIST.includes(m))));
});

supabaseCompatRouter.patch('/roles/:id', express.json({ limit: '1mb' }), bearerUser, (req, res) => {
  if (!requireAdminFlag(req, res)) return;
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(req.params.id);
  if (!role) return fail(res, 404, 'Role not found');
  const { name, description, modules } = req.body || {};
  const updates = [];
  const params = [];
  if (name !== undefined) { updates.push('name = ?'); params.push(String(name).trim()); }
  if (description !== undefined) { updates.push('description = ?'); params.push(description || null); }
  if (updates.length) {
    updates.push('updated_at = ?');
    params.push(now());
    params.push(role.id);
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
  res.json(serializeRole(updated, mods));
});

supabaseCompatRouter.delete('/roles/:id', bearerUser, (req, res) => {
  if (!requireAdminFlag(req, res)) return;
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(req.params.id);
  if (!role) return fail(res, 404, 'Role not found');
  if (role.is_system) return fail(res, 400, 'System roles cannot be deleted', 'validation_failed');
  const student = db.prepare("SELECT id FROM roles WHERE name = 'Student'").get();
  if (student) db.prepare('UPDATE users SET role_id = ? WHERE role_id = ?').run(student.id, role.id);
  db.prepare('DELETE FROM roles WHERE id = ?').run(role.id);
  res.json({ deleted: role.id });
});

// ---------------------------------------------------------------------------
// Mount local routers under Supabase path prefixes (same handlers, new paths)
// ---------------------------------------------------------------------------

supabaseCompatRouter.use('/rest/v1', tablesRouter);
supabaseCompatRouter.use('/storage/v1/object', storageRouter);
// functionsRouter already mounts /ocr-parse-image and /extract-case-digest
supabaseCompatRouter.use('/functions/v1', functionsRouter);
// Native paths under /api/* remain available on the main app.
