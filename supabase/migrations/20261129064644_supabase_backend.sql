create extension if not exists pgcrypto with schema extensions;

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  is_system boolean not null default false,
  modules text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  law_school text,
  year_level text default '1L',
  preferred_font text default 'PlayfairDisplay',
  preferred_font_size text default '14px',
  preferred_paper_size text default 'A4',
  preferred_line_spacing text default '1.5',
  default_template text default 'standard',
  hide_empty_sections boolean default true,
  include_personal_notes boolean default true,
  note_type text,
  approval_status text not null default 'pending',
  role_id uuid references public.roles(id) on delete set null,
  is_super_admin boolean not null default false,
  is_anonymous boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_name text not null,
  course_code text,
  professor_name text,
  academic_year text,
  semester text,
  description text,
  color_tag text default '#8B1E1E',
  schedule jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.case_digests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  case_title text not null,
  petitioner text,
  respondent text,
  gr_number text,
  decision_date text,
  court text default 'Supreme Court of the Philippines',
  division text,
  ponente text,
  area_of_law text,
  related_subject text,
  facts text,
  procedural_history text,
  ratio_decidendi text,
  doctrine text,
  application_analysis text,
  disposition text,
  personal_notes text,
  source_url text,
  template_type text not null default 'standard',
  custom_sections jsonb not null default '[]'::jsonb,
  status text not null default 'draft',
  is_favorite boolean not null default false,
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  pdf_path text
);

create table if not exists public.case_digest_issues (
  id uuid primary key default gen_random_uuid(),
  case_digest_id uuid not null references public.case_digests(id) on delete cascade,
  issue_text text not null,
  ruling_text text not null,
  sort_order integer not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.case_digest_authorities (
  id uuid primary key default gen_random_uuid(),
  case_digest_id uuid not null references public.case_digests(id) on delete cascade,
  authority_title text not null,
  authority_type text not null,
  citation text,
  relevant_provision text,
  notes text,
  sort_order integer not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.study_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  case_digest_id uuid references public.case_digests(id) on delete set null,
  title text not null,
  content text not null,
  note_type text,
  tags text[] not null default '{}',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  title text not null,
  description text,
  due_date text,
  priority text not null default 'medium',
  status text not null default 'pending',
  estimated_duration integer default 60,
  completed_at text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.examinations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  examination_type text not null default 'midterm',
  examination_date text not null,
  topics_covered text,
  notes text,
  status text not null default 'scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_citations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  authority_type text not null default 'jurisprudence',
  authority_title text not null,
  citation text,
  gr_number text,
  decision_date text,
  provision text,
  source_url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  title text not null,
  document_type text default 'outline',
  file_path text,
  external_url text,
  file_type text,
  file_size bigint,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  deck_name text not null default 'Codal Provisions',
  category text default 'Civil Law',
  front_text text not null,
  back_text text not null,
  confidence_level text default 'new',
  leitner_box integer default 1,
  review_count integer default 0,
  last_reviewed_at text,
  next_review_at text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_maxims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  maxim text not null,
  meaning text,
  source text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.legal_papers (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  gr_number text,
  decision_date text,
  ponente text,
  source_portal_id text,
  source_portal_name text,
  source_url text,
  snippet text,
  legal_subject text,
  doctrine text,
  year text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subjects_user_id_idx on public.subjects (user_id);
create index if not exists case_digests_user_id_idx on public.case_digests (user_id);
create index if not exists case_digests_subject_id_idx on public.case_digests (subject_id);
create index if not exists case_digest_issues_digest_id_idx on public.case_digest_issues (case_digest_id);
create index if not exists case_digest_authorities_digest_id_idx on public.case_digest_authorities (case_digest_id);
create index if not exists study_notes_user_id_idx on public.study_notes (user_id);
create index if not exists study_tasks_user_id_idx on public.study_tasks (user_id);
create index if not exists examinations_user_id_idx on public.examinations (user_id);
create index if not exists legal_citations_user_id_idx on public.legal_citations (user_id);
create index if not exists study_documents_user_id_idx on public.study_documents (user_id);
create index if not exists flashcards_user_id_idx on public.flashcards (user_id);
create index if not exists legal_maxims_user_id_idx on public.legal_maxims (user_id);

insert into public.roles (id, name, description, is_system, modules)
values
  ('13f1f333-31da-48f4-a85a-b3657a701cba', 'Super Administrator', 'Full access', true, array['dashboard','subjects','digests','flashcards','recitation','notes','tasks','exams','library','citations','knowledge','settings','admin','roles']),
  ('bd8f76a1-67ac-416a-ae12-890bae5c0a73', 'Student', 'Standard student access', true, array['dashboard','subjects','digests','flashcards','recitation','notes','tasks','exams','library','citations','knowledge','settings'])
on conflict (id) do nothing;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_super_admin
  );
$$;

create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
  );
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, approval_status, role_id, is_super_admin, created_at, updated_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'email', new.email),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    'pending',
    (select id from public.roles where name = 'Student'),
    false,
    now(),
    now()
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.protect_profile_sensitive()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not public.is_super_admin() then
    if new.is_super_admin is distinct from old.is_super_admin
       or new.approval_status is distinct from old.approval_status
       or new.role_id is distinct from old.role_id then
      raise exception 'Sensitive profile fields cannot be changed by the user';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists protect_profile_sensitive on public.profiles;
create trigger protect_profile_sensitive before update on public.profiles for each row execute function public.protect_profile_sensitive();

do $$
declare t text;
begin
  for t in select unnest(array[
    'subjects','case_digests','study_notes','study_tasks','examinations',
    'legal_citations','study_documents','flashcards','legal_maxims'
  ]) loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_select on public.%I', t);
    execute format('create policy own_select on public.%I for select to authenticated using ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())))', t);
    execute format('drop policy if exists own_insert on public.%I', t);
    execute format('create policy own_insert on public.%I for insert to authenticated with check ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())))', t);
    execute format('drop policy if exists own_update on public.%I', t);
    execute format('create policy own_update on public.%I for update to authenticated using ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved()))) with check ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())))', t);
    execute format('drop policy if exists own_delete on public.%I', t);
    execute format('create policy own_delete on public.%I for delete to authenticated using ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())))', t);
  end loop;
end $$;

do $$
declare t text;
begin
  for t in select unnest(array['case_digest_issues','case_digest_authorities']) loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists parent_select on public.%I', t);
    execute format('create policy parent_select on public.%I for select to authenticated using ((select public.is_super_admin()) or exists (select 1 from public.case_digests d where d.id = case_digest_id and d.user_id = (select auth.uid()) and (select public.is_approved())))', t);
    execute format('drop policy if exists parent_insert on public.%I', t);
    execute format('create policy parent_insert on public.%I for insert to authenticated with check ((select public.is_super_admin()) or exists (select 1 from public.case_digests d where d.id = case_digest_id and d.user_id = (select auth.uid()) and (select public.is_approved())))', t);
    execute format('drop policy if exists parent_update on public.%I', t);
    execute format('create policy parent_update on public.%I for update to authenticated using ((select public.is_super_admin()) or exists (select 1 from public.case_digests d where d.id = case_digest_id and d.user_id = (select auth.uid()))) with check ((select public.is_super_admin()) or exists (select 1 from public.case_digests d where d.id = case_digest_id and d.user_id = (select auth.uid())))', t);
    execute format('drop policy if exists parent_delete on public.%I', t);
    execute format('create policy parent_delete on public.%I for delete to authenticated using ((select public.is_super_admin()) or exists (select 1 from public.case_digests d where d.id = case_digest_id and d.user_id = (select auth.uid())))', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
drop policy if exists profile_select on public.profiles;
create policy profile_select on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.is_super_admin()));
drop policy if exists profile_insert on public.profiles;
create policy profile_insert on public.profiles for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists profile_update on public.profiles;
create policy profile_update on public.profiles for update to authenticated using (id = (select auth.uid()) or (select public.is_super_admin())) with check (id = (select auth.uid()) or (select public.is_super_admin()));

alter table public.roles enable row level security;
drop policy if exists role_select on public.roles;
create policy role_select on public.roles for select to authenticated using (true);
drop policy if exists role_insert on public.roles;
create policy role_insert on public.roles for insert to authenticated with check ((select public.is_super_admin()));
drop policy if exists role_update on public.roles;
create policy role_update on public.roles for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
drop policy if exists role_delete on public.roles;
create policy role_delete on public.roles for delete to authenticated using ((select public.is_super_admin()));

alter table public.legal_papers enable row level security;
drop policy if exists legal_papers_select on public.legal_papers;
create policy legal_papers_select on public.legal_papers for select to authenticated using ((select public.is_approved()) or (select public.is_super_admin()));

create or replace function public.get_user_permissions()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case
    when public.is_super_admin() then jsonb_build_object(
      'role_id', '13f1f333-31da-48f4-a85a-b3657a701cba'::text,
      'role_name', 'Super Administrator',
      'modules', to_jsonb(array['dashboard','subjects','digests','flashcards','recitation','notes','tasks','exams','library','citations','knowledge','settings','admin','roles'])
    )
    else (
      select jsonb_build_object('role_id', r.id::text, 'role_name', r.name, 'modules', to_jsonb(r.modules))
      from public.profiles p join public.roles r on r.id = p.role_id
      where p.id = (select auth.uid())
    )
  end;
$$;

create or replace function public.admin_list_users()
returns setof jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_super_admin() then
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
    'subjects_count', (select count(*) from public.subjects s where s.user_id = p.id),
    'digests_count', (select count(*) from public.case_digests d where d.user_id = p.id),
    'notes_count', (select count(*) from public.study_notes n where n.user_id = p.id),
    'documents_count', (select count(*) from public.study_documents d where d.user_id = p.id),
    'flashcards_count', (select count(*) from public.flashcards f where f.user_id = p.id),
    'tasks_count', (select count(*) from public.study_tasks t where t.user_id = p.id)
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.roles r on r.id = p.role_id
  order by p.created_at;
end;
$$;

create or replace function public.admin_create_user(
  p_username text,
  p_password text,
  p_full_name text default null,
  p_role_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_email text;
  v_admin boolean := false;
  v_role_id uuid := coalesce(p_role_id, (select id from public.roles where name = 'Student'));
begin
  if not public.is_super_admin() then
    raise exception 'Forbidden';
  end if;
  if nullif(trim(p_username), '') is null or coalesce(length(p_password), 0) < 6 then
    raise exception 'Username and password are required';
  end if;
  v_email := case when p_username like '%@%' then lower(trim(p_username)) else lower(trim(p_username)) || '@lexstudious.local' end;
  select is_super_admin into v_admin from public.roles where id = v_role_id;
  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  values (v_id, 'authenticated', 'authenticated', v_email, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(), jsonb_build_object('username', trim(p_username), 'full_name', coalesce(p_full_name, trim(p_username)), 'email', v_email), jsonb_build_object('provider', 'lexstudious', 'is_super_admin', coalesce(v_admin, false)), now(), now());
  insert into public.profiles (id, email, full_name, approval_status, role_id, is_super_admin, created_at, updated_at)
  values (v_id, trim(p_username), coalesce(p_full_name, trim(p_username)), 'approved', v_role_id, coalesce(v_admin, false), now(), now())
  on conflict (id) do update set approval_status = 'approved', role_id = v_role_id, is_super_admin = coalesce(v_admin, false);
  return jsonb_build_object('id', v_id, 'email', trim(p_username), 'full_name', coalesce(p_full_name, trim(p_username)), 'approval_status', 'approved', 'role_id', v_role_id);
end;
$$;

create or replace function public.admin_update_user(
  p_user_id uuid,
  p_role integer default null,
  p_role_id uuid default null,
  p_approval_status text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_role_id uuid;
  v_admin boolean;
begin
  if not public.is_super_admin() then
    raise exception 'Forbidden';
  end if;
  if p_user_id = (select auth.uid()) and (p_role is not null or p_role_id is not null or p_approval_status is not null) then
    raise exception 'You cannot change your own role or approval status';
  end if;
  if p_role = 1 then
    v_role_id := '13f1f333-31da-48f4-a85a-b3657a701cba';
  elsif p_role = 0 then
    v_role_id := 'bd8f76a1-67ac-416a-ae12-890bae5c0a73';
  else
    v_role_id := p_role_id;
  end if;
  if v_role_id is not null then
    select is_super_admin into v_admin from public.roles where id = v_role_id;
  end if;
  update public.profiles p set
    role_id = coalesce(v_role_id, p.role_id),
    is_super_admin = coalesce(v_admin, p.is_super_admin),
    approval_status = coalesce(p_approval_status, p.approval_status),
    updated_at = now()
  where p.id = p_user_id;
  if not found then
    raise exception 'User not found';
  end if;
  update auth.users u set
    raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('is_super_admin', coalesce(v_admin, false)),
    updated_at = now()
  where u.id = p_user_id;
  return jsonb_build_object('id', p_user_id, 'role_id', v_role_id, 'approval_status', p_approval_status);
end;
$$;

create or replace function public.admin_delete_user(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Forbidden';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'You cannot delete your own account';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id and is_super_admin)
     and (select count(*) from public.profiles where is_super_admin) <= 1 then
    raise exception 'Cannot delete the last super administrator';
  end if;
  delete from auth.users where id = p_user_id;
  return jsonb_build_object('deleted', p_user_id);
end;
$$;

grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.is_approved() to authenticated;
grant execute on function public.get_user_permissions() to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_create_user(text, text, text, uuid) to authenticated;
grant execute on function public.admin_update_user(uuid, integer, uuid, text) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('documents', 'documents', false, 26214400, array['application/pdf','image/png','image/jpeg','image/webp','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('study_attachments', 'study_attachments', false, 26214400, array['application/pdf','image/png','image/jpeg','image/webp','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('avatars', 'avatars', false, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists storage_select_own on storage.objects;
create policy storage_select_own on storage.objects for select to authenticated
using (bucket_id in ('documents','study_attachments','avatars') and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_super_admin())));
drop policy if exists storage_insert_own on storage.objects;
create policy storage_insert_own on storage.objects for insert to authenticated
with check (bucket_id in ('documents','study_attachments','avatars') and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_super_admin())));
drop policy if exists storage_update_own on storage.objects;
create policy storage_update_own on storage.objects for update to authenticated
using (bucket_id in ('documents','study_attachments','avatars') and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_super_admin())))
with check (bucket_id in ('documents','study_attachments','avatars') and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_super_admin())));
drop policy if exists storage_delete_own on storage.objects;
create policy storage_delete_own on storage.objects for delete to authenticated
using (bucket_id in ('documents','study_attachments','avatars') and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_super_admin())));
