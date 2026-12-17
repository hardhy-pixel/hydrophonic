-- Super admin role and people's names.
--   super_admin: everything, and the only role that manages access (invite, remove, change roles).
--   owner:       everything except managing access.
--   helper:      no money records.
-- The person who created a farm becomes its super admin. Applied to "hydro" on 2026-12-17.

alter table public.farm_members drop constraint farm_members_role_check;
alter table public.farm_members add constraint farm_members_role_check
  check (role in ('super_admin', 'owner', 'helper'));
alter table public.farm_invites drop constraint farm_invites_role_check;
alter table public.farm_invites add constraint farm_invites_role_check
  check (role in ('super_admin', 'owner', 'helper'));

alter table public.farm_members add column name text
  check (name is null or length(trim(name)) between 1 and 60);

update public.farm_members m set role = 'super_admin'
from public.farms f
where f.id = m.farm_id and f.created_by = m.user_id;

-- Owners and super admins see everything.
create or replace function private.is_farm_owner(f uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.farm_members m
    where m.farm_id = f and m.user_id = (select auth.uid()) and m.role in ('owner', 'super_admin'));
$$;

create function private.is_farm_admin(f uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.farm_members m
    where m.farm_id = f and m.user_id = (select auth.uid()) and m.role = 'super_admin');
$$;
revoke all on function private.is_farm_admin(uuid) from public, anon;
grant execute on function private.is_farm_admin(uuid) to authenticated;

-- Access is managed by super admins only.
drop policy "owners remove others" on public.farm_members;
create policy "admins remove others" on public.farm_members
  for delete to authenticated using (private.is_farm_admin(farm_id) and user_id <> (select auth.uid()));

drop policy "owners and invitees see invites" on public.farm_invites;
create policy "admins and invitees see invites" on public.farm_invites
  for select to authenticated
  using (private.is_farm_admin(farm_id) or email = lower(coalesce((select auth.jwt() ->> 'email'), '')));
drop policy "owners invite" on public.farm_invites;
create policy "admins invite" on public.farm_invites
  for insert to authenticated with check (private.is_farm_admin(farm_id));
drop policy "owners cancel invites" on public.farm_invites;
create policy "admins cancel invites" on public.farm_invites
  for delete to authenticated using (private.is_farm_admin(farm_id));

-- The name a person chose (kept in their account's metadata).
create function private.my_name() returns text
language sql stable set search_path = '' as $$
  select nullif(left(trim(coalesce((select auth.jwt()) -> 'user_metadata' ->> 'name', '')), 60), '');
$$;
revoke all on function private.my_name() from public, anon;
grant execute on function private.my_name() to authenticated;

create or replace function public.create_farm(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  fid uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  insert into public.farms (name, created_by) values (trim(p_name), uid) returning id into fid;
  insert into public.farm_members (farm_id, user_id, role, email, name)
  values (fid, uid, 'super_admin', lower(coalesce((select auth.jwt() ->> 'email'), '')), private.my_name());
  return fid;
end;
$$;

create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  em text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  n integer;
begin
  if uid is null or em = '' then return 0; end if;
  insert into public.farm_members (farm_id, user_id, role, email, name)
  select i.farm_id, uid, i.role, em, private.my_name() from public.farm_invites i where i.email = em
  on conflict (farm_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.farm_invites i where i.email = em;
  return n;
end;
$$;

-- Sets the caller's name on every farm they belong to.
create function public.set_my_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Not signed in'; end if;
  update public.farm_members set name = nullif(left(trim(coalesce(p_name, '')), 60), '')
  where user_id = (select auth.uid());
end;
$$;

-- Super admins change someone's role. A farm always keeps at least one super admin.
create function public.set_member_role(p_farm uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_farm_admin(p_farm) then raise exception 'Only a super admin can change access'; end if;
  if p_role not in ('super_admin', 'owner', 'helper') then raise exception 'Unknown role'; end if;
  perform pg_advisory_xact_lock(hashtextextended('members:' || p_farm::text, 0));
  if p_role <> 'super_admin' and not exists (
    select 1 from public.farm_members
    where farm_id = p_farm and role = 'super_admin' and user_id <> p_user) then
    raise exception 'The farm needs at least one super admin';
  end if;
  update public.farm_members set role = p_role where farm_id = p_farm and user_id = p_user;
end;
$$;

revoke all on function public.set_my_name(text), public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_my_name(text), public.set_member_role(uuid, uuid, text) to authenticated;
