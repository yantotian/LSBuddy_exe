do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant usage on schema private to supabase_auth_admin';
    execute 'grant execute on function private.handle_new_user(jsonb) to supabase_auth_admin';
    execute 'grant execute on function public.handle_new_user() to supabase_auth_admin';
  end if;
end $$;
