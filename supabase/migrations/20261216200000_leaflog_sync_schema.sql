-- LeafLog cloud sync: farms, members (owner / helper), invites, and one generic records table.
-- The app is local-first; this database is the shared copy that devices sync with.
-- Applied to the Supabase project "hydro" on 2026-12-16.

create table public.farms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.farm_members (
  farm_id uuid not null references public.farms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'helper')),
  email text not null,
  joined_at timestamptz not null default now(),
  primary key (farm_id, user_id)
);
create index farm_members_user_idx on public.farm_members (user_id);

create table public.farm_invites (
  farm_id uuid not null references public.farms (id) on delete cascade,
  email text not null check (email = lower(trim(email)) and position('@' in email) > 1),
  role text not null default 'helper' check (role in ('owner', 'helper')),
  invited_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (farm_id, email)
);

-- Every synced record from the app: table name + id + JSON body.
-- seq increases with every write and is the pull cursor for devices.
create sequence public.records_seq;
create table public.records (
  farm_id uuid not null references public.farms (id) on delete cascade,
  tbl text not null check (tbl in (
    'varieties', 'reservoirs', 'systems', 'batches', 'observations', 'readings', 'reservoirActions',
    'tasks', 'harvests', 'stockLots', 'stockMoves', 'customers', 'orders', 'payments', 'expenses')),
  id text not null check (length(id) between 1 and 200),
  data jsonb not null default '{}'::jsonb,
  updated_at bigint not null, -- client time in ms of the change; newest change wins
  deleted boolean not null default false,
  seq bigint not null,
  updated_by uuid,
  primary key (farm_id, tbl, id)
);
create index records_pull_idx on public.records (farm_id, seq);

-- ---------- membership helpers (security definer: no RLS recursion) ----------

create function public.is_farm_member(f uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.farm_members m where m.farm_id = f and m.user_id = (select auth.uid()));
$$;

create function public.is_farm_owner(f uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.farm_members m
    where m.farm_id = f and m.user_id = (select auth.uid()) and m.role = 'owner');
$$;

-- Helpers can use everything except money records.
create function public.can_access_records(f uuid, t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_farm_owner(f) or (public.is_farm_member(f) and t not in ('payments', 'expenses'));
$$;

-- ---------- records write trigger ----------
-- 1. Newest change wins: a late-arriving older change keeps the stored row.
-- 2. Writes for one farm are serialised (advisory lock), so seq order = commit order
--    and a device pulling "seq > cursor" can never skip a row.
create function public.records_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.farm_id::text, 0));
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old;
  end if;
  new.seq := nextval('public.records_seq');
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

create trigger records_before_write
before insert or update on public.records
for each row execute function public.records_before_write();

-- ---------- RPCs ----------

-- Creates a farm with the caller as owner.
create function public.create_farm(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  fid uuid;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  insert into public.farms (name, created_by) values (trim(p_name), uid) returning id into fid;
  insert into public.farm_members (farm_id, user_id, role, email)
  values (fid, uid, 'owner', lower(coalesce((select auth.jwt() ->> 'email'), '')));
  return fid;
end;
$$;

-- Joins every farm that invited the caller's (confirmed) email. Returns how many.
create function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  em text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  n integer;
begin
  if uid is null or em = '' then return 0; end if;
  insert into public.farm_members (farm_id, user_id, role, email)
  select i.farm_id, uid, i.role, em from public.farm_invites i where i.email = em
  on conflict (farm_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.farm_invites i where i.email = em;
  return n;
end;
$$;

-- The caller's farms and role in each.
create function public.my_farms() returns table (farm_id uuid, name text, role text)
language sql stable security definer set search_path = '' as $$
  select f.id, f.name, m.role
  from public.farm_members m join public.farms f on f.id = m.farm_id
  where m.user_id = (select auth.uid())
  order by m.joined_at;
$$;

revoke all on function public.is_farm_member(uuid), public.is_farm_owner(uuid), public.can_access_records(uuid, text),
  public.records_before_write(), public.create_farm(text), public.accept_invites(), public.my_farms() from public, anon;
grant execute on function public.is_farm_member(uuid), public.is_farm_owner(uuid), public.can_access_records(uuid, text),
  public.create_farm(text), public.accept_invites(), public.my_farms() to authenticated;

-- ---------- row level security ----------

alter table public.farms enable row level security;
alter table public.farm_members enable row level security;
alter table public.farm_invites enable row level security;
alter table public.records enable row level security;

revoke all on public.farms, public.farm_members, public.farm_invites, public.records from anon;
grant select, update on public.farms to authenticated;
grant select, delete on public.farm_members to authenticated;
grant select, insert, delete on public.farm_invites to authenticated;
grant select, insert, update on public.records to authenticated;

create policy "members see their farm" on public.farms
  for select to authenticated using (public.is_farm_member(id));
create policy "owners rename their farm" on public.farms
  for update to authenticated using (public.is_farm_owner(id)) with check (public.is_farm_owner(id));

create policy "members see who is on the farm" on public.farm_members
  for select to authenticated using (public.is_farm_member(farm_id));
create policy "owners remove others" on public.farm_members
  for delete to authenticated using (public.is_farm_owner(farm_id) and user_id <> (select auth.uid()));

create policy "owners and invitees see invites" on public.farm_invites
  for select to authenticated
  using (public.is_farm_owner(farm_id) or email = lower(coalesce((select auth.jwt() ->> 'email'), '')));
create policy "owners invite" on public.farm_invites
  for insert to authenticated with check (public.is_farm_owner(farm_id));
create policy "owners cancel invites" on public.farm_invites
  for delete to authenticated using (public.is_farm_owner(farm_id));

create policy "members read records" on public.records
  for select to authenticated using (public.can_access_records(farm_id, tbl));
create policy "members add records" on public.records
  for insert to authenticated with check (public.can_access_records(farm_id, tbl));
create policy "members change records" on public.records
  for update to authenticated
  using (public.can_access_records(farm_id, tbl)) with check (public.can_access_records(farm_id, tbl));
