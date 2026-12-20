-- Consolidate digest authorities into canonical legal_citations (one prevailing per user+citation_key)
alter table public.legal_citations add column if not exists citation_key text;
alter table public.case_digest_authorities add column if not exists legal_citation_id uuid references public.legal_citations(id) on delete set null;

create index if not exists legal_citations_user_key_idx on public.legal_citations (user_id, citation_key);
create index if not exists case_digest_authorities_legal_citation_id_idx on public.case_digest_authorities (legal_citation_id);

-- Backfill/dedupe
DO $$
DECLARE
  r record;
  a record;
  v_key text;
  v_prev_id uuid;
  v_dup_id uuid;
  v_new_id uuid;
  v_now timestamptz := now();
BEGIN
  -- 1) compute keys for existing legal_citations
  UPDATE public.legal_citations
  SET citation_key = concat_ws('|',
    coalesce(nullif(regexp_replace(lower(trim(coalesce(authority_type,''))), '\s+', '_', 'g'), ''), 'other'),
    coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(authority_title,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
    coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(citation,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
    coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(provision,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
    coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(gr_number,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), '')
  )
  WHERE citation_key is null or citation_key = '';

  -- 2) merge duplicate legal_citations per user+key
  FOR r IN
    SELECT user_id, citation_key, array_agg(id order by
      ((case when nullif(authority_title,'') is not null then 1 else 0 end) +
       (case when nullif(citation,'') is not null then 1 else 0 end) +
       (case when nullif(provision,'') is not null then 1 else 0 end) +
       (case when nullif(gr_number,'') is not null then 1 else 0 end) +
       (case when nullif(decision_date,'') is not null then 1 else 0 end) +
       (case when nullif(source_url,'') is not null then 1 else 0 end) +
       (case when nullif(notes,'') is not null then 1 else 0 end) +
       (case when nullif(subject_id::text,'') is not null then 1 else 0 end) +
       (case when nullif(authority_type,'') is not null then 1 else 0 end)) desc,
      created_at asc nulls last, id asc
    ) as ids
    FROM public.legal_citations
    WHERE citation_key is not null
    GROUP BY user_id, citation_key
    HAVING count(*) > 1
  LOOP
    v_prev_id := r.ids[1];
    -- merge missing fields from others
    UPDATE public.legal_citations p SET
      authority_type = coalesce(nullif(p.authority_type,''), d.authority_type, p.authority_type),
      authority_title = coalesce(nullif(p.authority_title,''), d.authority_title, p.authority_title),
      citation = coalesce(nullif(p.citation,''), d.citation),
      gr_number = coalesce(nullif(p.gr_number,''), d.gr_number),
      decision_date = coalesce(nullif(p.decision_date,''), d.decision_date),
      provision = coalesce(nullif(p.provision,''), d.provision),
      source_url = coalesce(nullif(p.source_url,''), d.source_url),
      notes = coalesce(nullif(p.notes,''), d.notes),
      subject_id = coalesce(p.subject_id, d.subject_id),
      updated_at = v_now
    FROM (
      SELECT
        max(authority_type) filter (where nullif(authority_type,'') is not null) as authority_type,
        max(authority_title) filter (where nullif(authority_title,'') is not null) as authority_title,
        max(citation) filter (where nullif(citation,'') is not null) as citation,
        max(gr_number) filter (where nullif(gr_number,'') is not null) as gr_number,
        max(decision_date) filter (where nullif(decision_date,'') is not null) as decision_date,
        max(provision) filter (where nullif(provision,'') is not null) as provision,
        max(source_url) filter (where nullif(source_url,'') is not null) as source_url,
        max(notes) filter (where nullif(notes,'') is not null) as notes,
        max(subject_id::text)::uuid as subject_id
      FROM public.legal_citations WHERE id = any(r.ids)
    ) d
    WHERE p.id = v_prev_id;

    FOREACH v_dup_id IN ARRAY r.ids[2:array_length(r.ids,1)] LOOP
      UPDATE public.case_digest_authorities SET legal_citation_id = v_prev_id WHERE legal_citation_id = v_dup_id;
      DELETE FROM public.legal_citations WHERE id = v_dup_id;
    END LOOP;
  END LOOP;

  -- 3) link/create canonical citations for every digest authority
  FOR a IN
    SELECT da.*, d.user_id, d.subject_id as digest_subject_id
    FROM public.case_digest_authorities da
    JOIN public.case_digests d ON d.id = da.case_digest_id
  LOOP
    v_key := concat_ws('|',
      coalesce(nullif(regexp_replace(lower(trim(coalesce(a.authority_type,''))), '\s+', '_', 'g'), ''), 'other'),
      coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(a.authority_title,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
      coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(a.citation,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
      coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(a.relevant_provision,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
      ''
    );

    SELECT id INTO v_prev_id FROM public.legal_citations
    WHERE user_id = a.user_id AND citation_key = v_key
    ORDER BY created_at asc nulls last LIMIT 1;

    IF v_prev_id IS NULL THEN
      -- try matching legacy row with null key
      SELECT id INTO v_prev_id FROM public.legal_citations
      WHERE user_id = a.user_id AND citation_key is null
        AND concat_ws('|',
          coalesce(nullif(regexp_replace(lower(trim(coalesce(authority_type,''))), '\s+', '_', 'g'), ''), 'other'),
          coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(authority_title,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
          coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(citation,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
          coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(provision,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), ''),
          coalesce(nullif(btrim(regexp_replace(lower(regexp_replace(coalesce(gr_number,''), '<[^>]*>', ' ', 'g')), '\s+', ' ', 'g')), '"''`.,;:()[]{}- '), '')
        ) = v_key
      LIMIT 1;
      IF v_prev_id IS NOT NULL THEN
        UPDATE public.legal_citations SET citation_key = v_key WHERE id = v_prev_id;
      END IF;
    END IF;

    IF v_prev_id IS NULL THEN
      v_new_id := gen_random_uuid();
      INSERT INTO public.legal_citations (id, user_id, subject_id, authority_type, authority_title, citation, provision, notes, citation_key, created_at, updated_at)
      VALUES (v_new_id, a.user_id, a.digest_subject_id, coalesce(nullif(a.authority_type,''),'other'), a.authority_title, a.citation, a.relevant_provision, a.notes, v_key, coalesce(a.created_at, v_now), v_now)
      ON CONFLICT DO NOTHING;
      SELECT id INTO v_prev_id FROM public.legal_citations WHERE user_id = a.user_id AND citation_key = v_key LIMIT 1;
      IF v_prev_id IS NULL THEN v_prev_id := v_new_id; END IF;
    ELSE
      UPDATE public.legal_citations SET
        provision = coalesce(nullif(provision,''), a.relevant_provision),
        notes = coalesce(nullif(notes,''), a.notes),
        citation = coalesce(nullif(citation,''), a.citation),
        subject_id = coalesce(subject_id, a.digest_subject_id),
        citation_key = coalesce(citation_key, v_key),
        updated_at = v_now
      WHERE id = v_prev_id;
    END IF;

    IF a.legal_citation_id is distinct from v_prev_id THEN
      UPDATE public.case_digest_authorities SET legal_citation_id = v_prev_id WHERE id = a.id;
    END IF;
  END LOOP;
END $$;

-- enforce no-double-citation (prevailing) per user
create unique index if not exists legal_citations_user_citation_key_uidx on public.legal_citations (user_id, citation_key) where citation_key is not null;
