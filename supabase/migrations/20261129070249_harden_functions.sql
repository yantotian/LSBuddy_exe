create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.is_super_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_super_admin
  );
$$;

create or replace function private.is_approved()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
  );
$$;

create or replace function private.get_user_permissions()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_super_admin() then jsonb_build_object(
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

create or replace function private.admin_create_user(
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
  if not private.is_super_admin() then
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

create or replace function private.admin_update_user(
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
  if not private.is_super_admin() then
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

create or replace function private.admin_delete_user(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() then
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

create or replace function private.handle_new_user(p_user jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, approval_status, role_id, is_super_admin, created_at, updated_at)
  values (
    (p_user->>'id')::uuid,
    coalesce(p_user->'raw_user_meta_data'->>'email', p_user->>'email'),
    coalesce(p_user->'raw_user_meta_data'->>'full_name', split_part(coalesce(p_user->>'email', ''), '@', 1)),
    'pending',
    (select id from public.roles where name = 'Student'),
    false,
    now(),
    now()
  )
  on conflict (id) do nothing;
end;
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.is_super_admin() $$;

create or replace function public.is_approved()
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.is_approved() $$;

create or replace function public.get_user_permissions()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.get_user_permissions() $$;

create or replace function public.admin_list_users()
returns setof jsonb language sql stable security invoker set search_path = ''
as $$ select * from private.admin_list_users() $$;

create or replace function public.admin_create_user(
  p_username text,
  p_password text,
  p_full_name text default null,
  p_role_id uuid default null
)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_create_user(p_username, p_password, p_full_name, p_role_id) $$;

create or replace function public.admin_update_user(
  p_user_id uuid,
  p_role integer default null,
  p_role_id uuid default null,
  p_approval_status text default null
)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_update_user(p_user_id, p_role, p_role_id, p_approval_status) $$;

create or replace function public.admin_delete_user(p_user_id uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.admin_delete_user(p_user_id) $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  perform private.handle_new_user(to_jsonb(new));
  return new;
end;
$$;

revoke all on function public.is_super_admin() from public, anon, authenticated;
revoke all on function public.is_approved() from public, anon, authenticated;
revoke all on function public.get_user_permissions() from public, anon, authenticated;
revoke all on function public.admin_list_users() from public, anon, authenticated;
revoke all on function public.admin_create_user(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.admin_update_user(uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_delete_user(uuid) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

revoke all on function private.is_super_admin() from public, anon;
revoke all on function private.is_approved() from public, anon;
revoke all on function private.get_user_permissions() from public, anon;
revoke all on function private.admin_list_users() from public, anon;
revoke all on function private.admin_create_user(text, text, text, uuid) from public, anon;
revoke all on function private.admin_update_user(uuid, integer, uuid, text) from public, anon;
revoke all on function private.admin_delete_user(uuid) from public, anon;
revoke all on function private.handle_new_user(jsonb) from public, anon;

grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.is_approved() to authenticated;
grant execute on function public.get_user_permissions() to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_create_user(text, text, text, uuid) to authenticated;
grant execute on function public.admin_update_user(uuid, integer, uuid, text) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;

grant execute on function private.is_super_admin() to authenticated;
grant execute on function private.is_approved() to authenticated;
grant execute on function private.get_user_permissions() to authenticated;
grant execute on function private.admin_list_users() to authenticated;
grant execute on function private.admin_create_user(text, text, text, uuid) to authenticated;
grant execute on function private.admin_update_user(uuid, integer, uuid, text) to authenticated;
grant execute on function private.admin_delete_user(uuid) to authenticated;
grant execute on function private.handle_new_user(jsonb) to authenticated;
