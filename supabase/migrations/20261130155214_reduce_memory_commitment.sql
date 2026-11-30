-- Reduce free-tier memory commitment:
-- 1) One RPC replaces five exact-count dashboard requests (fewer concurrent backends).
-- 2) Covering indexes for foreign keys flagged by the performance advisor.
-- 3) admin_list_users: aggregate each table once instead of 6 correlated counts per profile.

-- ---------------------------------------------------------------------------
-- 1. Dashboard stats RPC (single statement, RLS-aware, SECURITY INVOKER)
-- ---------------------------------------------------------------------------
create or replace function public.get_dashboard_stats()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'notes_count', (
      select count(*) from public.study_notes
      where user_id = (select auth.uid())
    ),
    'citations_count', (
      select count(*) from public.legal_citations
      where user_id = (select auth.uid())
    ),
    'digests_count', (
      select count(*) from public.case_digests
      where user_id = (select auth.uid())
    ),
    'tasks_count', (
      select count(*) from public.study_tasks
      where user_id = (select auth.uid())
    ),
    'completed_tasks_count', (
      select count(*) from public.study_tasks
      where user_id = (select auth.uid()) and status = 'completed'
    )
  );
$$;

revoke all on function public.get_dashboard_stats() from public, anon;
grant execute on function public.get_dashboard_stats() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Missing foreign-key indexes (performance advisor: unindexed_foreign_keys)
-- ---------------------------------------------------------------------------
create index if not exists examinations_subject_id_idx
  on public.examinations (subject_id);
create index if not exists flashcards_subject_id_idx
  on public.flashcards (subject_id);
create index if not exists legal_citations_subject_id_idx
  on public.legal_citations (subject_id);
create index if not exists legal_maxims_subject_id_idx
  on public.legal_maxims (subject_id);
create index if not exists study_documents_subject_id_idx
  on public.study_documents (subject_id);
create index if not exists study_tasks_subject_id_idx
  on public.study_tasks (subject_id);
create index if not exists study_notes_subject_id_idx
  on public.study_notes (subject_id);
create index if not exists study_notes_case_digest_id_idx
  on public.study_notes (case_digest_id);
create index if not exists profiles_role_id_idx
  on public.profiles (role_id);

-- ---------------------------------------------------------------------------
-- 3. admin_list_users: one aggregate pass per table instead of
--    6 correlated count(*) subqueries evaluated once per profile.
-- ---------------------------------------------------------------------------
create or replace function private.admin_list_users()
returns setof jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'Forbidden';
  end if;
  return query
  select jsonb_build_object(
    'id', p.id,
    'email', coalesce(u.raw_user_meta_data->>'username', u.email),
    'role', case when p.is_super_admin then 1 else 0 end,
    'is_anonymous', case when p.is_anonymous then 1 else 0 end,
    'created_at', p.created_at,
    'approval_status', p.approval_status,
    'role_id', p.role_id,
    'role_name', r.name,
    'full_name', p.full_name,
    'law_school', p.law_school,
    'subjects_count', coalesce(sc.n, 0),
    'digests_count', coalesce(dc.n, 0),
    'notes_count', coalesce(nc.n, 0),
    'documents_count', coalesce(doc.n, 0),
    'flashcards_count', coalesce(fc.n, 0),
    'tasks_count', coalesce(tc.n, 0)
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.roles r on r.id = p.role_id
  left join (
    select user_id, count(*) as n from public.subjects group by user_id
  ) sc on sc.user_id = p.id
  left join (
    select user_id, count(*) as n from public.case_digests group by user_id
  ) dc on dc.user_id = p.id
  left join (
    select user_id, count(*) as n from public.study_notes group by user_id
  ) nc on nc.user_id = p.id
  left join (
    select user_id, count(*) as n from public.study_documents group by user_id
  ) doc on doc.user_id = p.id
  left join (
    select user_id, count(*) as n from public.flashcards group by user_id
  ) fc on fc.user_id = p.id
  left join (
    select user_id, count(*) as n from public.study_tasks group by user_id
  ) tc on tc.user_id = p.id
  order by p.created_at;
end;
$$;
