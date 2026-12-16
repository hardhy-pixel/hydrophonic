-- Permission helpers are used by row level security policies only; keep them out of the public API.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

alter function public.is_farm_member(uuid) set schema private;
alter function public.is_farm_owner(uuid) set schema private;
alter function public.can_access_records(uuid, text) set schema private;

-- Same function (policies keep pointing at it), body now refers to the private schema.
create or replace function private.can_access_records(f uuid, t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_farm_owner(f) or (private.is_farm_member(f) and t not in ('payments', 'expenses'));
$$;

-- Trigger functions need no EXECUTE grant to fire.
revoke execute on function public.records_before_write() from public, anon, authenticated;
