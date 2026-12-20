'use strict';

/**
 * Add legal_citation_id link on case_digest_authorities and citation_key on legal_citations.
 * Backfill: consolidate duplicate citations into one prevailing row per (user_id, citation_key),
 * then link every digest authority to its canonical legal_citations row.
 */

function norm(value) {
  if (value == null) return '';
  return String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^[\s"'`.,;:()\[\]{}-]+|[\s"'`.,;:()\[\]{}-]+$/g, '');
}

function normalizeType(value) {
  const v = norm(value).replace(/[\s-]+/g, '_');
  return v || 'other';
}

function citationKey(row) {
  return [
    normalizeType(row.authority_type),
    norm(row.authority_title),
    norm(row.citation),
    norm(row.provision || row.relevant_provision),
    norm(row.gr_number),
  ].join('|');
}

function nonEmpty(v) {
  return v != null && String(v).trim().length > 0;
}

function completeness(row) {
  const fields = [
    row.authority_title,
    row.citation,
    row.provision || row.relevant_provision,
    row.gr_number,
    row.decision_date,
    row.source_url,
    row.notes,
    row.subject_id,
    row.authority_type,
  ];
  return fields.reduce((n, v) => n + (nonEmpty(v) ? 1 : 0), 0);
}

function ts(v) {
  if (!v) return Number.POSITIVE_INFINITY;
  const t = Date.parse(v);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

function pickPrevailing(rows) {
  return rows.slice().sort((a, b) => {
    const d = completeness(b) - completeness(a);
    if (d !== 0) return d;
    const ta = ts(a.created_at);
    const tb = ts(b.created_at);
    if (ta !== tb) return ta - tb;
    return String(a.id || '').localeCompare(String(b.id || ''));
  })[0];
}

function mergeFields(prevailing, incoming) {
  const out = { ...prevailing };
  const prefer = (k, srcK = k) => {
    if (!nonEmpty(out[k]) && nonEmpty(incoming[srcK])) out[k] = incoming[srcK];
  };
  prefer('authority_type');
  prefer('authority_title');
  prefer('citation');
  prefer('gr_number');
  prefer('decision_date');
  prefer('provision', 'provision');
  prefer('provision', 'relevant_provision');
  prefer('source_url');
  prefer('notes');
  prefer('subject_id');
  return out;
}

function hasColumn(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

module.exports = {
  id: '0012_legal_citation_links',
  name: 'Link digest authorities to canonical legal citations',
  up(db) {
    const now = new Date().toISOString();

    if (!hasColumn(db, 'legal_citations', 'citation_key')) {
      db.exec(`ALTER TABLE legal_citations ADD COLUMN citation_key TEXT;`);
    }
    if (!hasColumn(db, 'case_digest_authorities', 'legal_citation_id')) {
      db.exec(`ALTER TABLE case_digest_authorities ADD COLUMN legal_citation_id TEXT REFERENCES legal_citations(id) ON DELETE SET NULL;`);
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_legal_citations_user_key ON legal_citations(user_id, citation_key);
      CREATE INDEX IF NOT EXISTS idx_digest_auth_legal_citation_id ON case_digest_authorities(legal_citation_id);
    `);

    const citations = db.prepare(`SELECT * FROM legal_citations`).all();
    const byUserKey = new Map();
    for (const c of citations) {
      const key = c.citation_key || citationKey(c);
      if (c.citation_key !== key) {
        db.prepare(`UPDATE legal_citations SET citation_key = ? WHERE id = ?`).run(key, c.id);
        c.citation_key = key;
      }
      const mapKey = `${c.user_id}::${key}`;
      const arr = byUserKey.get(mapKey) || [];
      arr.push(c);
      byUserKey.set(mapKey, arr);
    }

    const remap = new Map();
    for (const [mapKey, rows] of byUserKey.entries()) {
      if (rows.length <= 1) continue;
      const prevailing = pickPrevailing(rows);
      let merged = { ...prevailing };
      for (const row of rows) {
        if (row.id === prevailing.id) continue;
        merged = mergeFields(merged, row);
        remap.set(row.id, prevailing.id);
      }
      db.prepare(`
        UPDATE legal_citations
        SET authority_type = ?, authority_title = ?, citation = ?, gr_number = ?, decision_date = ?,
            provision = ?, source_url = ?, notes = ?, subject_id = ?, citation_key = ?, updated_at = ?
        WHERE id = ?
      `).run(
        normalizeType(merged.authority_type),
        merged.authority_title,
        merged.citation || null,
        merged.gr_number || null,
        merged.decision_date || null,
        merged.provision || null,
        merged.source_url || null,
        merged.notes || null,
        merged.subject_id || null,
        prevailing.citation_key || mapKey.split('::').slice(1).join('::'),
        now,
        prevailing.id
      );
      for (const row of rows) {
        if (row.id === prevailing.id) continue;
        db.prepare(`UPDATE case_digest_authorities SET legal_citation_id = ? WHERE legal_citation_id = ?`).run(prevailing.id, row.id);
        db.prepare(`DELETE FROM legal_citations WHERE id = ?`).run(row.id);
      }
    }

    const authorities = db.prepare(`
      SELECT a.*, d.user_id, d.subject_id AS digest_subject_id, d.source_url AS digest_source_url, d.gr_number AS digest_gr_number
      FROM case_digest_authorities a
      JOIN case_digests d ON d.id = a.case_digest_id
    `).all();

    const selectCanonical = db.prepare(`SELECT * FROM legal_citations WHERE user_id = ? AND citation_key = ? ORDER BY created_at ASC`);
    const insertCanonical = db.prepare(`
      INSERT INTO legal_citations (id, user_id, subject_id, authority_type, authority_title, citation, gr_number, decision_date, provision, source_url, notes, citation_key, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateCanonical = db.prepare(`
      UPDATE legal_citations SET authority_type = ?, authority_title = ?, citation = ?, gr_number = ?, decision_date = ?,
        provision = ?, source_url = ?, notes = ?, subject_id = ?, citation_key = ?, updated_at = ?
      WHERE id = ?
    `);
    const linkAuthority = db.prepare(`UPDATE case_digest_authorities SET legal_citation_id = ? WHERE id = ?`);
    const { randomUUID } = require('node:crypto');

    for (const a of authorities) {
      if (a.legal_citation_id && remap.get(a.legal_citation_id)) {
        linkAuthority.run(remap.get(a.legal_citation_id), a.id);
        a.legal_citation_id = remap.get(a.legal_citation_id);
      }
      const key = citationKey(a);
      let canonicalRows = selectCanonical.all(a.user_id, key);
      let canonical = canonicalRows[0];
      if (!canonical) {
        // Try to find a legacy row missing key
        const legacy = db.prepare(`SELECT * FROM legal_citations WHERE user_id = ?`).all(a.user_id).find((r) => citationKey(r) === key);
        if (legacy) {
          db.prepare(`UPDATE legal_citations SET citation_key = ? WHERE id = ?`).run(key, legacy.id);
          canonical = { ...legacy, citation_key: key };
        }
      }
      if (!canonical) {
        const id = randomUUID();
        insertCanonical.run(
          id,
          a.user_id,
          a.digest_subject_id || null,
          normalizeType(a.authority_type),
          a.authority_title,
          a.citation || null,
          null,
          null,
          a.relevant_provision || null,
          null,
          a.notes || null,
          key,
          a.created_at || now,
          now
        );
        canonical = { id };
      } else {
        const merged = mergeFields(canonical, {
          authority_type: a.authority_type,
          authority_title: a.authority_title,
          citation: a.citation,
          provision: a.relevant_provision,
          notes: a.notes,
          subject_id: canonical.subject_id || a.digest_subject_id,
        });
        updateCanonical.run(
          normalizeType(merged.authority_type),
          merged.authority_title,
          merged.citation || null,
          merged.gr_number || null,
          merged.decision_date || null,
          merged.provision || null,
          merged.source_url || null,
          merged.notes || null,
          merged.subject_id || null,
          key,
          now,
          canonical.id
        );
      }
      if (a.legal_citation_id !== canonical.id) {
        linkAuthority.run(canonical.id, a.id);
      }
    }

    // Unique index after dedupe
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_legal_citations_user_key ON legal_citations(user_id, citation_key) WHERE citation_key IS NOT NULL;`);
  },
};
