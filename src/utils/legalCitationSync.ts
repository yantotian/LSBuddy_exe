export type CitationLike = {
  authority_type?: string | null;
  authority_title?: string | null;
  citation?: string | null;
  gr_number?: string | null;
  decision_date?: string | null;
  provision?: string | null;
  relevant_provision?: string | null;
  source_url?: string | null;
  notes?: string | null;
  subject_id?: string | null;
  case_digest_id?: string | null;
  citation_key?: string | null;
  id?: string | null;
  user_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type LegalCitationRow = CitationLike & {
  id: string;
  user_id: string;
  authority_type: string;
  authority_title: string;
  citation?: string | null;
  gr_number?: string | null;
  decision_date?: string | null;
  provision?: string | null;
  source_url?: string | null;
  notes?: string | null;
  subject_id?: string | null;
  citation_key?: string | null;
  created_at?: string;
  updated_at?: string;
};

function norm(value: unknown): string {
  if (value == null) return '';
  return String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^[\s"'`.,;:()[\]{}-]+|[\s"'`.,;:()[\]{}-]+$/g, '');
}

export function normalizeCitationType(value: unknown): string {
  const v = norm(value).replace(/[\s-]+/g, '_');
  return v || 'other';
}

export function buildCitationKey(input: CitationLike): string {
  const type = normalizeCitationType(input.authority_type);
  const title = norm(input.authority_title);
  const citation = norm(input.citation);
  const provision = norm(input.provision ?? input.relevant_provision);
  // Intentionally exclude gr_number: case_digest_authorities has no gr_number column,
  // and cross-module matching must stay stable between digest authorities and organizer citations.
  return [type, title, citation, provision].join('|');
}

export function citationKeysCompatible(a: CitationLike, b: CitationLike): boolean {
  const ka = buildCitationKey(a);
  const kb = buildCitationKey(b);
  if (ka === kb) return true;
  // Legacy key shape (included gr_number as 5th segment). Compare on stable first 4 segments.
  const seg = (k: string) => k.split('|').slice(0, 4).join('|');
  return seg(ka) === seg(kb);
}

function nonEmpty(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

function completeness(row: CitationLike): number {
  const fields = [
    row.authority_title,
    row.citation,
    row.provision ?? row.relevant_provision,
    row.gr_number,
    row.decision_date,
    row.source_url,
    row.notes,
    row.subject_id,
    row.authority_type,
  ];
  return fields.reduce((n, v) => n + (nonEmpty(v) ? 1 : 0), 0);
}

function ts(value?: string | null): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const t = Date.parse(value);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

export function pickPrevailingCitation<T extends CitationLike>(rows: T[]): T {
  return [...rows].sort((a, b) => {
    const d = completeness(b) - completeness(a);
    if (d !== 0) return d;
    const ta = ts(a.created_at);
    const tb = ts(b.created_at);
    if (ta !== tb) return ta - tb;
    return String(a.id || '').localeCompare(String(b.id || ''));
  })[0];
}

export function mergeCitationFields<T extends CitationLike>(prevailing: T, incoming: CitationLike): T {
  const merged: any = { ...prevailing };
  const prefer = (key: keyof CitationLike) => {
    if (!nonEmpty(merged[key]) && nonEmpty(incoming[key])) merged[key] = incoming[key];
  };
  prefer('authority_type');
  prefer('authority_title');
  prefer('citation');
  prefer('gr_number');
  prefer('decision_date');
  prefer('provision');
  prefer('source_url');
  prefer('notes');
  prefer('subject_id');
  if (!nonEmpty(merged.citation_key)) merged.citation_key = buildCitationKey(merged);
  return merged;
}

export function toLegalCitationRow(input: CitationLike & { user_id: string }): Omit<LegalCitationRow, 'id' | 'created_at' | 'updated_at'> & { citation_key: string } {
  const authority_title = String(input.authority_title || '').trim();
  const authority_type = normalizeCitationType(input.authority_type);
  const row = {
    user_id: input.user_id,
    subject_id: input.subject_id || null,
    authority_type,
    authority_title,
    citation: (input.citation || null) as string | null,
    gr_number: (input.gr_number || null) as string | null,
    decision_date: (input.decision_date || null) as string | null,
    provision: ((input.provision ?? input.relevant_provision) || null) as string | null,
    source_url: (input.source_url || null) as string | null,
    notes: (input.notes || null) as string | null,
    citation_key: '',
  };
  row.citation_key = buildCitationKey(row);
  return row;
}

function isMissingColumnError(error: any): boolean {
  const msg = String(error?.message || error?.details || error || '').toLowerCase();
  return msg.includes('citation_key') && (msg.includes('column') || msg.includes('schema cache') || msg.includes('pgrst'));
}

export async function ensureCanonicalLegalCitation(
  supabase: any,
  userId: string,
  input: CitationLike
): Promise<LegalCitationRow | null> {
  const base = toLegalCitationRow({ ...input, user_id: userId });
  if (!base.authority_title) return null;

  const { data: existingRows, error: findErr } = await supabase
    .from('legal_citations')
    .select('*')
    .eq('user_id', userId)
    .eq('citation_key', base.citation_key);

  let citationKeySupported = true;
  if (findErr) {
    // Backward compat if migration not applied yet: fall back to computed-key match.
    if (!isMissingColumnError(findErr)) throw findErr;
    citationKeySupported = false;
    const { data: loose, error: looseErr } = await supabase
      .from('legal_citations')
      .select('*')
      .eq('user_id', userId);
    if (looseErr) throw looseErr;
    const match = (loose || []).find((r: any) => buildCitationKey(r) === base.citation_key) || null;
    if (match) {
      const merged = mergeCitationFields(match, base);
      const patch: any = {
        authority_type: merged.authority_type,
        authority_title: merged.authority_title,
        citation: merged.citation || null,
        gr_number: merged.gr_number || null,
        decision_date: merged.decision_date || null,
        provision: merged.provision || null,
        source_url: merged.source_url || null,
        notes: merged.notes || null,
        subject_id: merged.subject_id || null,
        updated_at: new Date().toISOString(),
      };
      const { data: updated, error: upErr } = await supabase.from('legal_citations').update(patch).eq('id', match.id).select().single();
      if (upErr) throw upErr;
      return updated as LegalCitationRow;
    }
    const { citation_key: _ck, ...insertBase } = base as any;
    const { data: created, error: insErr } = await supabase.from('legal_citations').insert(insertBase).select().single();
    if (insErr) throw insErr;
    return created as LegalCitationRow;
  }

  let existing = (existingRows || []) as LegalCitationRow[];
  if (existing.length === 0) {
    // Key-format drift safety: scan user's citations and match by computed key (also tolerates legacy key shapes).
    const { data: allRows } = await supabase.from('legal_citations').select('*').eq('user_id', userId);
    existing = ((allRows || []) as LegalCitationRow[]).filter((r) => buildCitationKey(r) === base.citation_key || citationKeysCompatible(r, base));
  }

  if (existing.length > 0) {
    const prevailing = pickPrevailingCitation(existing);
    const merged = mergeCitationFields(prevailing, base);
    const patch: any = {
      authority_type: merged.authority_type,
      authority_title: merged.authority_title,
      citation: merged.citation || null,
      gr_number: merged.gr_number || null,
      decision_date: merged.decision_date || null,
      provision: merged.provision || null,
      source_url: merged.source_url || null,
      notes: merged.notes || null,
      subject_id: merged.subject_id || null,
      citation_key: base.citation_key,
      updated_at: new Date().toISOString(),
    };
    let { data: updated, error: upErr } = await supabase.from('legal_citations').update(patch).eq('id', prevailing.id).select().single();
    if (upErr && isMissingColumnError(upErr)) {
      citationKeySupported = false;
      const { citation_key: _ck, ...fallback } = patch;
      ({ data: updated, error: upErr } = await supabase.from('legal_citations').update(fallback).eq('id', prevailing.id).select().single());
    }
    if (upErr) throw upErr;

    const dupIds = existing.filter((r) => r.id !== prevailing.id).map((r) => r.id);
    if (dupIds.length > 0) {
      await supabase.from('case_digest_authorities').update({ legal_citation_id: prevailing.id }).in('legal_citation_id', dupIds);
      await supabase.from('legal_citations').delete().in('id', dupIds);
    }
    return updated as LegalCitationRow;
  }

  const insertRow: any = { ...base, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  let { data: created, error: insErr } = await supabase
    .from('legal_citations')
    .insert(insertRow)
    .select()
    .single();
  if (insErr && isMissingColumnError(insErr)) {
    citationKeySupported = false;
    const { citation_key: _ck, ...fallback } = insertRow;
    ({ data: created, error: insErr } = await supabase.from('legal_citations').insert(fallback).select().single());
  }

  if (!insErr) return created as LegalCitationRow;

  const msg = String(insErr?.message || '').toLowerCase();
  if (msg.includes('duplicate') || msg.includes('unique') || msg.includes('23505')) {
    const { data: raced } = await supabase.from('legal_citations').select('*').eq('user_id', userId);
    const rows = ((raced || []) as LegalCitationRow[]).filter((r) => buildCitationKey(r) === base.citation_key || citationKeysCompatible(r, base));
    const row = rows.length ? pickPrevailingCitation(rows) : null;
    if (row) return row;
  }
  if (citationKeySupported === false) {
    // should not happen; surface original
  }
  throw insErr;
}

export async function consolidateLegalCitationsForUser(supabase: any, userId: string): Promise<{ merged: number; linked: number }> {
  const { data: citations, error: citErr } = await supabase.from('legal_citations').select('*').eq('user_id', userId);
  if (citErr) throw citErr;
  const { data: digests, error: digErr } = await supabase.from('case_digests').select('id').eq('user_id', userId);
  if (digErr) throw digErr;
  const digestIds = (digests || []).map((d: any) => d.id).filter(Boolean);
  let authorities: any[] = [];
  if (digestIds.length > 0) {
    const { data: authRows, error: authErr } = await supabase
      .from('case_digest_authorities')
      .select('*')
      .in('case_digest_id', digestIds);
    if (authErr) throw authErr;
    authorities = authRows || [];
  }

  const byKey = new Map<string, LegalCitationRow>();
  let merged = 0;
  let citationKeySupported = (citations || []).some((c: any) => 'citation_key' in c);
  for (const c of (citations || []) as LegalCitationRow[]) {
    const key = buildCitationKey(c);
    if (citationKeySupported && c.citation_key !== key) {
      const { error: keyErr } = await supabase.from('legal_citations').update({ citation_key: key }).eq('id', c.id);
      if (keyErr && isMissingColumnError(keyErr)) citationKeySupported = false;
      else c.citation_key = key;
    }
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, c);
      continue;
    }
    const prevailing = pickPrevailingCitation([existing, c]);
    const other = prevailing.id === existing.id ? c : existing;
    const mergedRow = mergeCitationFields(prevailing, other);
    const mergePatch: any = {
      authority_type: mergedRow.authority_type,
      authority_title: mergedRow.authority_title,
      citation: mergedRow.citation || null,
      gr_number: mergedRow.gr_number || null,
      decision_date: mergedRow.decision_date || null,
      provision: mergedRow.provision || null,
      source_url: mergedRow.source_url || null,
      notes: mergedRow.notes || null,
      subject_id: mergedRow.subject_id || null,
      updated_at: new Date().toISOString(),
    };
    if (citationKeySupported) mergePatch.citation_key = key;
    const { error: mergeErr } = await supabase.from('legal_citations').update(mergePatch).eq('id', prevailing.id);
    if (mergeErr && isMissingColumnError(mergeErr) && citationKeySupported) {
      citationKeySupported = false;
      const { citation_key: _ck, ...fallback } = mergePatch;
      await supabase.from('legal_citations').update(fallback).eq('id', prevailing.id);
    }
    await supabase.from('case_digest_authorities').update({ legal_citation_id: prevailing.id }).eq('legal_citation_id', other.id);
    await supabase.from('legal_citations').delete().eq('id', other.id);
    byKey.set(key, { ...prevailing, ...mergedRow, citation_key: key } as LegalCitationRow);
    merged += 1;
  }

  let linked = 0;
  for (const a of authorities) {
    const key = buildCitationKey(a);
    let canonical = byKey.get(key);
    if (!canonical) {
      canonical = (await ensureCanonicalLegalCitation(supabase, userId, a)) as LegalCitationRow;
      if (canonical) byKey.set(key, canonical);
    } else {
      const patch: any = { updated_at: new Date().toISOString() };
      if (!nonEmpty(canonical.provision) && nonEmpty(a.relevant_provision)) patch.provision = a.relevant_provision;
      if (!nonEmpty(canonical.citation) && nonEmpty(a.citation)) patch.citation = a.citation;
      if (!nonEmpty(canonical.notes) && nonEmpty(a.notes)) patch.notes = a.notes;
      if (Object.keys(patch).length > 1) {
        const updated = await supabase.from('legal_citations').update(patch).eq('id', canonical.id).select().single();
        if (updated.data) { canonical = updated.data as LegalCitationRow; byKey.set(key, canonical); }
      }
    }
    if (canonical && a.legal_citation_id !== canonical.id) {
      const { error: linkErr } = await supabase.from('case_digest_authorities').update({ legal_citation_id: canonical.id }).eq('id', a.id);
      if (!linkErr) linked += 1;
    }
  }
  return { merged, linked };
}
