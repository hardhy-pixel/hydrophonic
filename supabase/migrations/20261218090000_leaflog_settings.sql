-- Farm settings (for example the time tank readings are due) sync like other records, in a
-- new 'settings' table. Everyone on the farm reads them; only owners and super admins change them.

alter table public.records drop constraint records_tbl_check;
alter table public.records add constraint records_tbl_check check (tbl in (
  'varieties', 'reservoirs', 'systems', 'batches', 'observations', 'readings', 'reservoirActions',
  'tasks', 'harvests', 'stockLots', 'stockMoves', 'customers', 'orders', 'payments', 'expenses',
  'settings'));

create function private.can_write_records(f uuid, t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_access_records(f, t) and (t <> 'settings' or private.is_farm_owner(f));
$$;
revoke execute on function private.can_write_records(uuid, text) from public, anon;
grant execute on function private.can_write_records(uuid, text) to authenticated;

drop policy "members add records" on public.records;
create policy "members add records" on public.records
  for insert to authenticated with check (private.can_write_records(farm_id, tbl));

drop policy "members change records" on public.records;
create policy "members change records" on public.records
  for update to authenticated
  using (private.can_write_records(farm_id, tbl)) with check (private.can_write_records(farm_id, tbl));
