/**
 * Generic Row-Level-Security-enforcing REST tables API.
 *
 * Mirrors the PostgREST-style queries the frontend used against Supabase:
 *   GET    /api/:table?select=...&eq_col=...&in_col=...&ilike_col=...&or=...&order=...&limit=n
 *   POST   /api/:table                          (insert object or array)
 *   PATCH  /api/:table?eq_col=...               (body = updates)
 *   DELETE /api/:table?eq_col=...
 *
 * Every request is scoped to the authenticated user (former RLS policies).
 */
import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, isAdmin } from './auth.js';
import {
  db,
  now,
  uuid,
  serializeRow,
  defaultsForInsert,
  USER_OWNED_TABLES,
  CHILD_TABLES,
  ALL_TABLES,
  EMBEDDED_RELATIONS,
  TABLE_COLUMNS,
} from './db.js';

export const tablesRouter = express.Router();

const tablesRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
});

const SELECT_ALL = '*';

function badRequest(res, message, code = '400') {
  res.status(400).json({ message, code });
}

function assertTable(res, table) {
  if (!ALL_TABLES.includes(table)) {
    badRequest(res, `Unknown table: ${table}`, '404');
    return false;
  }
  return true;
}

function trustedTableIdentifier(table) {
  if (!ALL_TABLES.includes(table)) {
    throw new BadRequestError(`Unknown table: ${table}`);
  }
  return `"${table}"`;
}

class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
    this.code = '400';
  }
}

function badFieldError(table, col) {
  return new BadRequestError(`Invalid column "${col}" for table "${table}"`);
}

function assertAllowedColumn(table, col) {
  const allowed = TABLE_COLUMNS[table] || [];
  if (!allowed.includes(col)) {
    throw badFieldError(table, col);
  }
  return col;
}

/** Parse query params into a SQL WHERE clause scoped to the user. */
function buildWhere(table, req) {
  const clauses = [];
  const params = [];

  const q = req.query;

  // ----- equality filters (eq_col=value and PostgREST col=eq.value) -----
  for (const [key, value] of Object.entries(q)) {
    const eqMatch = /^eq_(.+)$/.exec(key);
    const inMatch = /^in_(.+)$/.exec(key);
    const ilikeMatch = /^ilike_(.+)$/.exec(key);
    const gtMatch = /^gt_(.+)$/.exec(key);
    const ltMatch = /^lt_(.+)$/.exec(key);
    const isMatch = /^is_(.+)$/.exec(key);
    // PostgREST: key is "col" and value is "eq.value" / "in.(a,b)" / "is.null"
    const postgMatch = typeof value === 'string'
      ? /^(eq|neq|gt|gte|lt|lte|like|ilike|is|in)\.(.*)$/i.exec(value)
      : null;
    if (eqMatch) {
      assertAllowedColumn(table, eqMatch[1]);
      clauses.push(`${eqMatch[1]} = ?`);
      params.push(value);
    } else if (isMatch) {
      assertAllowedColumn(table, isMatch[1]);
      clauses.push(`${isMatch[1]} IS NULL`);
    } else if (inMatch) {
      assertAllowedColumn(table, inMatch[1]);
      const list = String(value).split(',').map((s) => s.trim());
      if (list.length === 0 || list.length > 1000) {
        throw new BadRequestError('Invalid filter: too many values');
      }
      clauses.push(`${inMatch[1]} IN (${list.map(() => '?').join(',')})`);
      params.push(...list);
    } else if (ilikeMatch) {
      assertAllowedColumn(table, ilikeMatch[1]);
      // Like Supabase, callers supply the % wildcards themselves.
      clauses.push(`${ilikeMatch[1]} LIKE ?`);
      params.push(String(value));
    } else if (gtMatch) {
      assertAllowedColumn(table, gtMatch[1]);
      clauses.push(`${gtMatch[1]} > ?`);
      params.push(value);
    } else if (ltMatch) {
      assertAllowedColumn(table, ltMatch[1]);
      clauses.push(`${ltMatch[1]} < ?`);
      params.push(value);
    } else if (postgMatch) {
      const col = key;
      const op = postgMatch[1].toLowerCase();
      assertAllowedColumn(table, col);
      const raw = postgMatch[2];
      if (op === 'eq') {
        clauses.push(`${col} = ?`);
        params.push(raw);
      } else if (op === 'neq') {
        clauses.push(`${col} <> ?`);
        params.push(raw);
      } else if (op === 'gt') {
        clauses.push(`${col} > ?`);
        params.push(raw);
      } else if (op === 'gte') {
        clauses.push(`${col} >= ?`);
        params.push(raw);
      } else if (op === 'lt') {
        clauses.push(`${col} < ?`);
        params.push(raw);
      } else if (op === 'lte') {
        clauses.push(`${col} <= ?`);
        params.push(raw);
      } else if (op === 'like' || op === 'ilike') {
        clauses.push(`${col} LIKE ?`);
        params.push(raw);
      } else if (op === 'is') {
        if (raw === 'null') clauses.push(`${col} IS NULL`);
        else if (raw === 'true') clauses.push(`${col} IS NOT NULL`);
        else if (raw === 'false') clauses.push(`${col} IS NOT NULL`);
        else clauses.push(`${col} = ?`);
        if (raw !== 'null' && raw !== 'true' && raw !== 'false') params.push(raw);
      } else if (op === 'in') {
        const list = String(raw)
          .replace(/^\(/, '')
          .replace(/\)$/, '')
          .split(',')
          .map((s) => s.trim().replace(/^"|"$/g, ''))
          .filter((s) => s.length > 0);
        if (list.length === 0 || list.length > 1000) {
          throw new BadRequestError('Invalid filter: too many values');
        }
        clauses.push(`${col} IN (${list.map(() => '?').join(',')})`);
        params.push(...list);
      }
    }
  }

  // ----- or(...) filters: repeated "or=col:op:value" params -----
  const orParams = Array.isArray(q.or) ? q.or : q.or ? [q.or] : [];
  if (orParams.length > 0) {
    const orGroups = orParams.map((raw) => {
      // raw is url-decoded already: "case_title:ilike:%term%"
      const parts = String(raw).split(/[:]/);
      if (parts.length < 3) {
        throw new BadRequestError('Invalid or= filter: expected col:op:value');
      }
      const col = String(parts[0]).trim();
      const op = parts[1];
      const val = parts.slice(2).join(':');
      assertAllowedColumn(table, col);
      const safeCol = TABLE_COLUMNS[table]?.includes(col) ? col : null;
      if (!safeCol) {
        throw new BadRequestError(`Unknown column "${col}"`);
      }
      if (op !== 'ilike' && op !== 'eq') {
        throw new BadRequestError(`Invalid or= operator "${op}"`);
      }
      if (op === 'ilike') {
        return { sql: `${safeCol} LIKE ?`, param: val };
      }
      return { sql: `${safeCol} = ?`, param: val };
    });
    const sql = `(${orGroups.map((g) => g.sql).join(' OR ')})`;
    clauses.push(sql);
    for (const g of orGroups) params.push(g.param);
  }

  return { clauses, params };
}

/** Split a select list on commas that are not inside parentheses. */
function splitSelectParts(selectParam) {
  const parts = [];
  let current = '';
  let depth = 0;
  for (const ch of String(selectParam)) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

/** Column projection. Support "*" and "col" lists; '*' inside "*, child(*)". */
function buildSelectExpressions(table, selectParam) {
  if (!selectParam) {
    return { columns: [SELECT_ALL], relations: [] };
  }
  const relations = [];
  const columns = [];
  for (const part of splitSelectParts(selectParam)) {
    // Child embed: issues(*)  or parent embed: subjects(subject_name, color_tag)
    const emb = /^([a-z_]+)\((.+)\)$/i.exec(part);
    if (emb && EMBEDDED_RELATIONS[table]?.[emb[1]]) {
      const meta = EMBEDDED_RELATIONS[table][emb[1]];
      const inner = emb[2].trim();
      const parentCols = meta.parentTable && inner && inner !== '*'
        ? inner.split(',').map((c) => c.trim()).filter(Boolean)
        : null;
      relations.push({ ...meta, embed: emb[1], parentColumns: parentCols });
    } else {
      columns.push(part);
    }
  }
  return { columns, relations };
}

function projectRows(table, rows, columns, relations = []) {
  if (!columns.includes(SELECT_ALL)) {
    const cols = new Set(columns);
    // Parent embeds are nested under their embed key, not top-level columns.
    for (const rel of relations) {
      if (rel.parentTable && rel.embed) cols.add(rel.embed);
    }
      return rows.map((row) => {
      const out = {};
      for (const [k, v] of Object.entries(row)) {
        if (cols.has(k)) out[k] = v;
      }
      // Parent embeds live under their embed key.
      for (const rel of relations) {
        if (rel.parentTable && rel.embed && rel.embed in row) {
          out[rel.embed] = row[rel.embed];
        }
      }
      return out;
    });
  }
  return rows;
}

function attachRelations(table, rows, relations, req) {
  for (const rel of relations) {
    // Parent embed (e.g. case_digests → subjects(subject_name)): many-to-one.
    if (rel.parentTable) {
      const fk = rel.fk;
      const ids = [...new Set(rows.map((r) => r[fk]).filter((v) => v != null))];
      if (ids.length === 0) {
        for (const row of rows) row[rel.embed] = null;
        continue;
      }
      const placeholders = ids.map(() => '?').join(',');
      let sql = `SELECT * FROM ${rel.parentTable} WHERE id IN (${placeholders})`;
      const sqlParams = [...ids];
      // User-owned parents (subjects, digests, …) are scoped to the caller.
      if (!isAdmin(req.user) && USER_OWNED_TABLES.includes(rel.parentTable)) {
        sql += ' AND user_id = ?';
        sqlParams.push(req.user.id);
      }
      const parents = db.prepare(sql).all(...sqlParams);
      const byId = new Map(parents.map((p) => [p.id, serializeRow(rel.parentTable, p)]));
      const project = rel.parentColumns && rel.parentColumns.length
        ? (p) => Object.fromEntries(rel.parentColumns.filter((c) => c in p).map((c) => [c, p[c]]))
        : (p) => p;
      for (const row of rows) {
        const parent = row[fk] != null ? byId.get(row[fk]) : null;
        row[rel.embed] = parent ? project(parent) : null;
      }
      continue;
    }

    // Child embed (e.g. case_digests → case_digest_issues(*))
    const { childTable, fk } = rel;
    const parentIds = rows.map((r) => r.id);
    if (parentIds.length === 0) continue;
    const placeholders = parentIds.map(() => '?').join(',');
    let sql = `SELECT c.* FROM ${childTable} c JOIN ${table} p ON p.id = c.${fk} ` +
      `WHERE c.${fk} IN (${placeholders})`;
    const sqlParams = [...parentIds];
    if (!isAdmin(req.user)) {
      sql += ' AND p.user_id = ?';
      sqlParams.push(req.user.id);
    }
    const childRows = db.prepare(sql).all(...sqlParams);
    const grouped = {};
    for (const c of childRows) {
      (grouped[c[fk]] ||= []).push(serializeRow(childTable, c));
    }
    for (const row of rows) {
      row[childTable] = grouped[row.id] || [];
    }
  }
  return rows;
}

function applyOrderAndLimit(sql, req, table) {
  let out = sql;
  if (req.query.order) {
    // Local style: order=col (+ ascending=false)
    // PostgREST/supabase-js: order=col.desc.nullslast (repeated params allowed)
    const orderParams = Array.isArray(req.query.order)
      ? req.query.order
      : [String(req.query.order)];
    const allowedCols = TABLE_COLUMNS[table] || [];
    const numericCols = new Set([
      'sort_order',
      'estimated_duration',
      'leitner_box',
      'review_count',
      'file_size',
    ]);
    const parts = [];
    for (const raw of orderParams) {
      const segments = String(raw).split('.');
      const orderCol = segments[0];
      assertAllowedColumn(table, orderCol);
      const trustedOrderCol = allowedCols.find((c) => c === orderCol);
      if (!trustedOrderCol) throw new BadRequestError('Unknown column', '400');
      let dir = 'ASC';
      if (segments.includes('desc')) dir = 'DESC';
      else if (segments.includes('asc')) dir = 'ASC';
      else if (req.query.ascending === 'false') dir = 'DESC';
      const orderExpr = numericCols.has(trustedOrderCol)
        ? trustedOrderCol
        : `${trustedOrderCol} COLLATE NOCASE`;
      parts.push(`${orderExpr} ${dir}`);
    }
    out += ` ORDER BY ${parts.join(', ')}, created_at ASC`;
  }
  if (req.query.limit !== undefined) {
    const limitRaw = parseInt(req.query.limit, 10);
    if (Number.isNaN(limitRaw) || limitRaw <= 0) {
      throw new BadRequestError('Invalid limit: must be a positive integer');
    }
    // Cap pagination to prevent dumping whole tables (DoS / memory blowup).
    const limit = Math.min(limitRaw, 1000);
    out += ` LIMIT ${limit}`;
  }
  return out;
}

const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function sanitizeSchedule(raw) {
  if (raw == null) return [];
  let arr;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw || '[]');
    } catch {
      throw new BadRequestError('Schedule must be valid JSON');
    }
  } else {
    arr = raw;
  }
  if (!Array.isArray(arr)) throw new BadRequestError('Schedule must be an array');
  if (arr.length > 20) throw new BadRequestError('Schedule supports at most 20 entries');
  const seen = new Set();
  const clean = arr.map((e) => {
    const day = String(e?.day || '').trim();
    const start = String(e?.start || '').trim();
    const end = String(e?.end || '').trim();
    if (!WEEK_DAYS.includes(day)) throw new BadRequestError(`Invalid day "${day}". Use Monday-Sunday.`);
    if (!TIME_RE.test(start)) throw new BadRequestError('Schedule start must be HH:MM');
    if (!TIME_RE.test(end)) throw new BadRequestError('Schedule end must be HH:MM');
    if (end <= start) throw new BadRequestError('Schedule end must be after start');
    const key = `${day}|${start}|${end}`;
    if (seen.has(key)) throw new BadRequestError(`Duplicate schedule entry ${day} ${start}-${end}`);
    seen.add(key);
    return { day, start, end };
  });
  // Reject overlapping entries on the same day.
  for (const day of WEEK_DAYS) {
    const entries = clean.filter((e) => e.day === day).sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < entries.length; i++) {
      if (entries[i].start < entries[i - 1].end) throw new BadRequestError(`Schedule entries overlap on ${day}`);
    }
  }
  return clean.sort((a, b) => WEEK_DAYS.indexOf(a.day) - WEEK_DAYS.indexOf(b.day) || a.start.localeCompare(b.start));
}

/** Ensure insert/update payloads can never escalate ownership. */
function stripForbiddenFields(req, table, payload) {
  const out = { ...payload };
  if (table === 'subjects' && out.schedule !== undefined) {
    out.schedule = JSON.stringify(sanitizeSchedule(out.schedule));
  }
  if (table === 'profiles') {
    // A profile is exactly the authenticated user's own row.
    out.id = req.user.id;
  } else if (USER_OWNED_TABLES.includes(table)) {
    out.user_id = req.user.id;
  }
  return out;
}

/** Verify a child row's parent belongs to the caller (ownership via joins). */
function assertParentOwnership(res, req, table, payload) {
  if (!CHILD_TABLES[table]) return true;
  const meta = CHILD_TABLES[table];
  const parentId = payload?.[meta.fk];
  if (!parentId) {
    badRequest(res, `${meta.fk} is required`);
    return false;
  }
  const parent = db
    .prepare(`SELECT id FROM ${meta.parentTable} WHERE id = ? AND user_id = ?`)
    .get(parentId, req.user.id);
  if (!parent) {
    badRequest(res, 'Parent record does not exist or is not owned by you', '403');
    return false;
  }
  return true;
}

tablesRouter.use(tablesRateLimiter);
tablesRouter.use(requireAuth);

// ---------------------------------------------------------------------------
// GET
// ---------------------------------------------------------------------------
tablesRouter.get('/:table', (req, res) => {
  const { table } = req.params;
  if (!assertTable(res, table)) return;
  const trustedTable = ALL_TABLES.find((t) => t === table);
  if (!trustedTable) return badRequest(res, 'Unknown table', '400');

  let clauses, params;
  try {
    ({ clauses, params } = buildWhere(trustedTable, req));
  } catch (err) {
    if (err instanceof BadRequestError) return badRequest(res, err.message, err.code);
    throw err;
  }

  // Super admins bypass row-level scoping (they may read every user's data,
  // optionally narrowing with eq_user_id filters themselves). Regular users
  // are always scoped to their own rows.
  if (!isAdmin(req.user)) {
    if (table === 'profiles') {
      clauses.push('id = ?');
      params.push(req.user.id);
    } else if (USER_OWNED_TABLES.includes(table)) {
      clauses.push('user_id = ?');
      params.push(req.user.id);
    } else if (CHILD_TABLES[table]) {
      const meta = CHILD_TABLES[table];
      clauses.push(
        `${meta.fk} IN (SELECT id FROM ${meta.parentTable} WHERE user_id = ?)`
      );
      params.push(req.user.id);
    }
  }

  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  const { columns, relations } = buildSelectExpressions(table, req.query.select);
  const isHead = req.query.head === 'true';

  if (isHead && req.query.count === 'exact') {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM ${trustedTable}${where}`).get(...params);
    return res.json({ count: row.n });
  }

  let sql;
  try {
    sql = applyOrderAndLimit(`SELECT * FROM ${trustedTable}${where}`, req, trustedTable);
  } catch (err) {
    if (err instanceof BadRequestError) return badRequest(res, err.message, err.code);
    throw err;
  }
  let rows;
  try {
    rows = db.prepare(sql).all(...params);
  } catch (err) {
    return res.status(400).json({ message: 'Invalid query', code: '400' });
  }

  // Handler chains use .eq('user_id', user.id) explicitly too; the forced
  // scoping above makes double-filtering harmless.

  if (relations.length) {
    rows = attachRelations(trustedTable, rows, relations, req);
  }
  const projected = projectRows(trustedTable, rows, columns, relations).map((r) => serializeRow(trustedTable, r));

  // Role rows: join role_permissions.modules for the admin UI.
  if (trustedTable === 'roles') {
    const perm = db.prepare('SELECT module FROM role_permissions WHERE role_id = ?');
    for (const row of projected) {
      row.modules = perm.all(row.id).map((p) => p.module);
      row.is_system = !!row.is_system;
    }
  }

  const single = req.query.single === 'true';
  if (single) {
    if (projected.length === 0) {
      return res.json({ data: null, error: { message: 'No rows found', code: 'PGRST116' } });
    }
    return res.json({ data: projected[0], error: null });
  }
  res.json({ data: projected, error: null });
});

// ---------------------------------------------------------------------------
// POST (insert)
// ---------------------------------------------------------------------------
tablesRouter.post('/:table', express.json({ limit: '10mb' }), (req, res) => {
  const { table } = req.params;
  if (!assertTable(res, table)) return;
  const safeTable = ALL_TABLES.find((t) => t === table);
  if (!safeTable) return badRequest(res, 'Unknown table');

  const payloads = Array.isArray(req.body) ? req.body : [req.body];
  if (payloads.length === 0) return badRequest(res, 'Empty insert payload');
  if (payloads.length > 100) return badRequest(res, 'Too many rows in one request (max 100)');

  const inserted = [];
  const insertTx = db.transaction(() => {
    for (const raw of payloads) {
      if (raw == null || typeof raw !== 'object') {
        throw Object.assign(new Error('Invalid insert payload'), { status: 400, code: '400' });
      }
      const payload = stripForbiddenFields(req, table, raw);
      // Linkage ownership (PATCH enforces this; POST must too — otherwise a
      // user can point their rows at another user's subject/digest).
      if (!isAdmin(req.user) && USER_OWNED_TABLES.includes(table)) {
        if (payload.subject_id) {
          const subj = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(payload.subject_id, req.user.id);
          if (!subj) {
            throw Object.assign(new Error('Referenced subject does not exist or is not owned by you'), { status: 403, code: '403' });
          }
        }
        if (payload.case_digest_id) {
          const digest = db.prepare('SELECT id FROM case_digests WHERE id = ? AND user_id = ?').get(payload.case_digest_id, req.user.id);
          if (!digest) {
            throw Object.assign(new Error('Referenced digest does not exist or is not owned by you'), { status: 403, code: '403' });
          }
        }
      }
      if (CHILD_TABLES[table]) {
        const meta = CHILD_TABLES[table];
        const parentSql = isAdmin(req.user)
          ? `SELECT id FROM ${meta.parentTable} WHERE id = ?`
          : `SELECT id FROM ${meta.parentTable} WHERE id = ? AND user_id = ?`;
        const parentArgs = isAdmin(req.user)
          ? [payload[meta.fk] ?? raw[meta.fk]]
          : [payload[meta.fk] ?? raw[meta.fk], req.user.id];
        const parent = db.prepare(parentSql).get(...parentArgs);
        if (!parent) {
          throw Object.assign(new Error('Parent record does not exist or is not owned by you'), {
            status: 403,
            code: '403',
          });
        }
      }
      const row = defaultsForInsert(table, payload);
      const cols = Object.keys(row);
      const sql = `INSERT INTO ${safeTable} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
      db.prepare(sql).run(...cols.map((c) => row[c]));
      inserted.push(serializeRow(table, db.prepare(`SELECT * FROM ${safeTable} WHERE id = ?`).get(row.id)));
    }
  });

  try {
    insertTx();
    res.status(201).json({ data: inserted, error: null });
  } catch (err) {
    const status = err.status || 500;
    console.error('[routes] insert failed:', err.message);
    // Don't leak raw SQLite details (UNIQUE/FK) to the client.
    const message = status === 400 ? 'Invalid or conflicting fields' : status === 403 ? 'Parent record does not exist or is not owned by you' : 'Insert failed';
    res.status(status).json({ data: null, error: { message, code: err.code || String(status) } });
  }
});

// ---------------------------------------------------------------------------
// PATCH (update) and DELETE — filters via query params
// ---------------------------------------------------------------------------
function scopedFilterSql(table, req) {
  const { clauses, params } = buildWhere(table, req);
  const clientFilterCount = clauses.length;
  if (isAdmin(req.user)) {
    return { where: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '', params, clientFilterCount };
  }
  if (table === 'profiles') {
    clauses.push('id = ?');
    params.push(req.user.id);
  } else if (USER_OWNED_TABLES.includes(table)) {
    clauses.push('user_id = ?');
    params.push(req.user.id);
  } else if (CHILD_TABLES[table]) {
    const meta = CHILD_TABLES[table];
    clauses.push(`${meta.fk} IN (SELECT id FROM ${meta.parentTable} WHERE user_id = ?)`);
    params.push(req.user.id);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
  return { where, params, clientFilterCount };
}

tablesRouter.patch('/:table', express.json({ limit: '10mb' }), (req, res) => {
  const { table } = req.params;
  if (!assertTable(res, table)) return;
  let where, params, clientFilterCount, safeTable;
  try {
    ({ where, params, clientFilterCount } = scopedFilterSql(table, req));
    safeTable = trustedTableIdentifier(table);
  } catch (err) {
    if (err instanceof BadRequestError) return badRequest(res, err.message, err.code);
    throw err;
  }
  // Require at least one client-supplied filter regardless of role (prevents accidental mass-update).
  if (clientFilterCount === 0) return badRequest(res, 'Update requires at least one filter (no full-table updates)');

  // H2: child rows may not be re-parented onto another user's digest.
  if (CHILD_TABLES[table] && req.body?.[CHILD_TABLES[table].fk]) {
    if (!assertParentOwnership(res, req, table, req.body)) return;
  }
  if (table === 'subjects' && req.body?.schedule !== undefined) {
    try {
      req.body.schedule = JSON.parse(JSON.stringify(sanitizeSchedule(req.body.schedule)));
    } catch (err) {
      if (err instanceof BadRequestError) return badRequest(res, err.message, err.code);
      throw err;
    }
  }
  // Validate subject linkage on user-owned tables (non-admin).
  if (!isAdmin(req.user) && USER_OWNED_TABLES.includes(table) && req.body?.subject_id) {
    const subj = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(req.body.subject_id, req.user.id);
    if (!subj) return badRequest(res, 'Referenced subject does not exist or is not owned by you', '403');
  }
  if (!isAdmin(req.user) && USER_OWNED_TABLES.includes(table) && req.body?.case_digest_id) {
    const digest = db.prepare('SELECT id FROM case_digests WHERE id = ? AND user_id = ?').get(req.body.case_digest_id, req.user.id);
    if (!digest) return badRequest(res, 'Referenced digest does not exist or is not owned by you', '403');
  }

  const updates = defaultsForInsert(table, req.body || {});
  delete updates.id;
  delete updates.created_at;
  if (isAdmin(req.user)) {
    // Admins may update other users' rows — ownership is not rewritten.
    if (!USER_OWNED_TABLES.includes(table) && table !== 'profiles') delete updates.user_id;
  } else if (table === 'profiles') {
    updates.id = req.user.id;
  } else if (USER_OWNED_TABLES.includes(table)) {
    updates.user_id = req.user.id;
  } else {
    delete updates.user_id; // child tables have no user_id column
  }
  if ('updated_at' in updates) updates.updated_at = now();

  const cols = Object.keys(updates);
  if (cols.length === 0) return badRequest(res, 'No valid fields to update');
  const setSql = cols.map((c) => `${c} = ?`).join(', ');
  const sql = `UPDATE ${safeTable} SET ${setSql}${where}`;
  try {
    db.prepare(sql).run(...cols.map((c) => updates[c]), ...params);
  } catch {
    return res.status(400).json({ message: 'Update failed (invalid values)', code: '400' });
  }

  const rows = db.prepare(`SELECT * FROM ${safeTable}${where}`).all(...params);
  res.json({ data: rows.map((r) => serializeRow(table, r)), error: null });
});

tablesRouter.delete('/:table', (req, res) => {
  const { table } = req.params;
  if (!assertTable(res, table)) return;
  let where, params, clientFilterCount, safeTable;
  try {
    ({ where, params, clientFilterCount } = scopedFilterSql(table, req));
    safeTable = trustedTableIdentifier(table);
  } catch (err) {
    if (err instanceof BadRequestError) return badRequest(res, err.message, err.code);
    throw err;
  }
  if (clientFilterCount === 0) return badRequest(res, 'Delete requires at least one filter (no full-table deletes)');

  try {
    db.prepare(`DELETE FROM ${safeTable}${where}`).run(...params);
  } catch {
    return res.status(400).json({ message: 'Delete failed', code: '400' });
  }
  res.json({ data: [], error: null });
});
