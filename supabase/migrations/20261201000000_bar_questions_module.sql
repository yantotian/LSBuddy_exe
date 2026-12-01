-- Bar Questions module: table, RLS, grants, and role access.

create table if not exists public.bar_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  question_text text not null,
  preferred_answer text not null,
  question_type text not null default 'essay',
  difficulty text not null default 'medium',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bar_questions_user_id_idx on public.bar_questions (user_id);
create index if not exists bar_questions_subject_id_idx on public.bar_questions (subject_id);

alter table public.bar_questions enable row level security;

drop policy if exists own_select on public.bar_questions;
create policy own_select on public.bar_questions for select to authenticated
  using ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())));

drop policy if exists own_insert on public.bar_questions;
create policy own_insert on public.bar_questions for insert to authenticated
  with check ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())));

drop policy if exists own_update on public.bar_questions;
create policy own_update on public.bar_questions for update to authenticated
  using ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())))
  with check ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())));

drop policy if exists own_delete on public.bar_questions;
create policy own_delete on public.bar_questions for delete to authenticated
  using ((select public.is_super_admin()) or (user_id = (select auth.uid()) and (select public.is_approved())));

grant select, insert, update, delete on public.bar_questions to authenticated;

-- Expose the module to every existing role (mirrors local migration 0010).
update public.roles
set modules = array_append(modules, 'bar_questions')
where not ('bar_questions' = any(modules));

-- Keep the super-admin permission payload in sync.
create or replace function private.get_user_permissions()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_super_admin() then jsonb_build_object(
      'role_id', '13f1f333-31da-48f4-a85a-b3657a701cba'::text,
      'role_name', 'Super Administrator',
      'modules', to_jsonb(array['dashboard','subjects','digests','flashcards','recitation','notes','tasks','exams','library','citations','bar_questions','knowledge','settings','admin','roles'])
    )
    else (
      select jsonb_build_object('role_id', r.id::text, 'role_name', r.name, 'modules', to_jsonb(r.modules))
      from public.profiles p join public.roles r on r.id = p.role_id
      where p.id = (select auth.uid())
    )
  end;
$$;
