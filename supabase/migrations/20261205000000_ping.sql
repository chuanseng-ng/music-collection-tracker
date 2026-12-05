-- Cheap RPC used by the maintenance worker to keep the free-tier project active.
create or replace function public.ping()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select 'ok'::text
$$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
