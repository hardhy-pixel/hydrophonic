-- WhatsApp numbers for the team, so the app can open a WhatsApp chat with tasks filled in.
-- Everyone on a farm can see the numbers (they already see each other's emails).
-- The super admin sets anyone's number; each person can set their own. Applied to "hydro" on 2026-12-17.

alter table public.farm_members add column phone text
  check (phone is null or phone ~ '^\+?[0-9 ()-]{6,20}$');
alter table public.farm_invites add column phone text
  check (phone is null or phone ~ '^\+?[0-9 ()-]{6,20}$');

create function public.set_member_phone(p_farm uuid, p_user uuid, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v text := nullif(trim(coalesce(p_phone, '')), '');
begin
  if (select auth.uid()) is null then raise exception 'Not signed in'; end if;
  if p_user <> (select auth.uid()) and not private.is_farm_admin(p_farm) then
    raise exception 'Only a super admin can change someone else''s number';
  end if;
  update public.farm_members set phone = v where farm_id = p_farm and user_id = p_user;
end;
$$;

-- Joining carries the number given with the invite.
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  em text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  n integer;
begin
  if uid is null or em = '' then return 0; end if;
  insert into public.farm_members (farm_id, user_id, role, email, name, phone)
  select i.farm_id, uid, i.role, em, private.my_name(), i.phone from public.farm_invites i where i.email = em
  on conflict (farm_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.farm_invites i where i.email = em;
  return n;
end;
$$;

revoke all on function public.set_member_phone(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_phone(uuid, uuid, text) to authenticated;
