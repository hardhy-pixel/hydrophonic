-- Gallery. Each photo's details (date, description, a small preview) sync as a 'photos' record
-- like everything else; the full-size picture lives in the private 'photos' storage bucket at
-- <farm id>/<photo id>.jpg. Every member of the farm, helpers included, can see, add and remove
-- the farm's photos. Nobody outside the farm can read them.

alter table public.records drop constraint records_tbl_check;
alter table public.records add constraint records_tbl_check check (tbl in (
  'varieties', 'reservoirs', 'systems', 'batches', 'observations', 'readings', 'reservoirActions',
  'tasks', 'harvests', 'stockLots', 'stockMoves', 'customers', 'orders', 'payments', 'expenses',
  'settings', 'photos'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg']);

-- True when `path` is "<farm id>/<file>" and the signed-in person belongs to that farm.
create function private.can_use_photo(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  farm text := split_part(path, '/', 1);
begin
  if farm !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return private.is_farm_member(farm::uuid);
end;
$$;
revoke execute on function private.can_use_photo(text) from public, anon;
grant execute on function private.can_use_photo(text) to authenticated;

create policy "farm members see photos" on storage.objects
  for select to authenticated using (bucket_id = 'photos' and private.can_use_photo(name));
create policy "farm members add photos" on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and private.can_use_photo(name));
create policy "farm members replace photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'photos' and private.can_use_photo(name))
  with check (bucket_id = 'photos' and private.can_use_photo(name));
create policy "farm members remove photos" on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and private.can_use_photo(name));
