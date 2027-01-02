-- Helpers don't see or set prices, and can't remove photos. Enforced here, not only in the app.
--   1. Reading: devices download through pull_records(). For helpers it leaves prices out
--      (variety prices, order line prices and delivery fees, standing-order prices).
--   2. Writing: when a helper saves a variety, order or customer, the server puts the prices
--      back from what it already holds (or from the variety's price for a new line). A helper's
--      save is corrected, never refused, so their phone never gets stuck unable to sync.
--   3. Uploading: devices send changes through push_records(), which checks each record the way
--      the table's own rules do. (Part 2 closes direct reading, and the usual upload needs it.)
--   4. Photos: a helper removing a photo is ignored (it comes back on their phone), and only
--      owners can delete photo files.
-- Part 2 (20270102100000) closes direct access to the records table, once every phone uses
-- pull_records() and push_records().

-- ---------- prices, the same way the app works them out (src/pricing.ts) ----------

create function private.nice_price(n numeric) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when n is null or n <= 0 then 0
    else round(n / s) * s
  end
  from (select case when n < 20 then 0.5 when n < 100 then 1 else 5 end as s) x;
$$;

-- The price a new order line starts at, for one variety record's data.
create function private.unit_price(v jsonb, grade text, unit text) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when v is null then 0
    when unit = 'kg' then coalesce(
      (v ->> 'pricePerKg')::numeric,
      private.nice_price(pph * 1000 / coalesce(
        (v ->> 'headWeightG')::numeric,
        case v ->> 'type' when 'romaine' then 300 when 'butterhead' then 200 when 'oakleaf' then 200
          when 'lollo' then 180 else 220 end)))
    when grade = 'B' then coalesce((v ->> 'priceSmall')::numeric, private.nice_price(pph * 0.6))
    else pph
  end
  from (select coalesce((v ->> 'pricePerHead')::numeric, 0) as pph) x;
$$;

-- Order lines as a helper's phone sends them, priced by the server: a line that matches one
-- already saved (same variety, size and unit) keeps that line's price; any other line takes the
-- price from `fallback` lines (a standing order) or else from the variety.
create function private.price_lines(f uuid, lines jsonb, saved jsonb, fallback jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  out jsonb := '[]'::jsonb;
  line jsonb;
  pool jsonb := coalesce(saved, '[]'::jsonb);
  spare jsonb := coalesce(fallback, '[]'::jsonb);
  k int;
  p numeric;
begin
  if jsonb_typeof(lines) <> 'array' then return lines; end if;
  for line in select * from jsonb_array_elements(lines) loop
    p := null;
    if jsonb_typeof(line) = 'object' then
      select i - 1 into k from jsonb_array_elements(pool) with ordinality e(x, i)
      where x ->> 'varietyId' = line ->> 'varietyId'
        and coalesce(x ->> 'grade', 'A') = coalesce(line ->> 'grade', 'A')
        and coalesce(x ->> 'unit', 'head') = coalesce(line ->> 'unit', 'head')
      order by i limit 1;
      if k is not null then
        p := (pool -> k ->> 'price')::numeric;
        pool := pool - k;
      else
        select (x ->> 'price')::numeric into p from jsonb_array_elements(spare) x
        where x ->> 'varietyId' = line ->> 'varietyId'
          and coalesce(x ->> 'grade', 'A') = coalesce(line ->> 'grade', 'A')
          and coalesce(x ->> 'unit', 'head') = coalesce(line ->> 'unit', 'head')
        limit 1;
      end if;
      if p is null then
        select private.unit_price(r.data, coalesce(line ->> 'grade', 'A'), coalesce(line ->> 'unit', 'head')) into p
        from public.records r
        where r.farm_id = f and r.tbl = 'varieties' and r.id = line ->> 'varietyId' and not r.deleted;
      end if;
      line := line || jsonb_build_object('price', coalesce(p, 0));
    end if;
    out := out || jsonb_build_array(line);
  end loop;
  return out;
end;
$$;

-- What a helper's phone gets: the record without prices.
create function private.without_prices(t text, d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when t = 'varieties' then (d - 'priceSmall' - 'pricePerKg') || '{"pricePerHead": 0}'::jsonb
    when t = 'orders' then d || jsonb_build_object(
      'deliveryFee', 0,
      'items', coalesce((select jsonb_agg(case when jsonb_typeof(i) = 'object' then i || '{"price": 0}'::jsonb else i end)
                         from jsonb_array_elements(case when jsonb_typeof(d -> 'items') = 'array' then d -> 'items' else '[]'::jsonb end) i),
                        '[]'::jsonb))
    when t = 'customers' and jsonb_typeof(d -> 'standing' -> 'items') = 'array' then jsonb_set(d, '{standing,items}',
      coalesce((select jsonb_agg(case when jsonb_typeof(i) = 'object' then i || '{"price": 0}'::jsonb else i end)
                from jsonb_array_elements(d -> 'standing' -> 'items') i), '[]'::jsonb))
    else d
  end;
$$;

revoke execute on function private.nice_price(numeric), private.unit_price(jsonb, text, text),
  private.price_lines(uuid, jsonb, jsonb, jsonb), private.without_prices(text, jsonb) from public, anon;
grant execute on function private.nice_price(numeric), private.unit_price(jsonb, text, text),
  private.price_lines(uuid, jsonb, jsonb, jsonb), private.without_prices(text, jsonb) to authenticated;

-- ---------- reading ----------

-- The farm's records changed after `p_after`, in seq order, as the caller may see them.
create function public.pull_records(p_farm uuid, p_after bigint, p_limit integer default 500)
returns table (tbl text, id text, data jsonb, updated_at bigint, deleted boolean, seq bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  owner boolean := private.is_farm_owner(p_farm);
begin
  if not private.is_farm_member(p_farm) then raise exception 'Not a member of this farm'; end if;
  return query
    select r.tbl, r.id, case when owner then r.data else private.without_prices(r.tbl, r.data) end,
           r.updated_at, r.deleted, r.seq
    from public.records r
    where r.farm_id = p_farm and r.seq > coalesce(p_after, 0)
      and (owner or r.tbl not in ('payments', 'expenses'))
    order by r.seq
    limit least(greatest(coalesce(p_limit, 500), 1), 1000);
end;
$$;
revoke all on function public.pull_records(uuid, bigint, integer) from public, anon;
grant execute on function public.pull_records(uuid, bigint, integer) to authenticated;

-- ---------- writing ----------

-- Saves changes from a device: [{tbl, id, data, updated_at, deleted}, ...]. All or nothing.
create function public.push_records(p_farm uuid, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_farm_member(p_farm) then raise exception 'Not a member of this farm'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'Send up to 1000 records at a time';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where not private.can_write_records(p_farm, e ->> 'tbl')) then
    raise exception 'You may not change some of these records';
  end if;
  insert into public.records (farm_id, tbl, id, data, updated_at, deleted)
  select p_farm, e ->> 'tbl', e ->> 'id', coalesce(e -> 'data', '{}'::jsonb), (e ->> 'updated_at')::bigint,
         coalesce((e ->> 'deleted')::boolean, false)
  from jsonb_array_elements(p_rows) e
  on conflict (farm_id, tbl, id) do update
    set data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted;
end;
$$;
revoke all on function public.push_records(uuid, jsonb) from public, anon;
grant execute on function public.push_records(uuid, jsonb) to authenticated;

create or replace function public.records_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  helper boolean;
  had jsonb; -- the saved record, if there is one and it isn't deleted
  prices numeric[];
begin
  perform pg_advisory_xact_lock(hashtextextended(new.farm_id::text, 0));
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old;
  end if;

  helper := private.is_farm_member(new.farm_id) and not private.is_farm_owner(new.farm_id);
  if helper then
    if tg_op = 'UPDATE' and not old.deleted then had := old.data; end if;

    -- A helper can't remove a photo: keep it, and send it back to their phone.
    if new.tbl = 'photos' and new.deleted and had is not null then
      new := old;
      new.seq := nextval('public.records_seq');
      return new;
    end if;

    if not new.deleted then
      if new.tbl = 'varieties' then
        new.data := new.data - 'pricePerHead' - 'priceSmall' - 'pricePerKg';
        if had is not null then
          new.data := new.data || jsonb_strip_nulls(jsonb_build_object(
            'pricePerHead', coalesce(had -> 'pricePerHead', '0'::jsonb),
            'priceSmall', had -> 'priceSmall',
            'pricePerKg', had -> 'pricePerKg'));
        else
          -- A new variety starts at the farm's usual price (the middle one).
          select array_agg(p order by p) into prices from (
            select (r.data ->> 'pricePerHead')::numeric p from public.records r
            where r.farm_id = new.farm_id and r.tbl = 'varieties' and not r.deleted and r.id <> new.id) x
          where p > 0;
          new.data := new.data || jsonb_build_object('pricePerHead',
            coalesce(prices[floor(coalesce(array_length(prices, 1), 0) / 2.0)::int + 1], 0));
        end if;

      elsif new.tbl = 'orders' then
        new.data := new.data || jsonb_build_object(
          'items', private.price_lines(new.farm_id, new.data -> 'items', had -> 'items',
            case when (new.data ->> 'fromStanding')::boolean is true then (
              select c.data -> 'standing' -> 'items' from public.records c
              where c.farm_id = new.farm_id and c.tbl = 'customers' and c.id = new.data ->> 'customerId' and not c.deleted)
            end),
          'deliveryFee', coalesce(had -> 'deliveryFee', '0'::jsonb));

      elsif new.tbl = 'customers' and jsonb_typeof(new.data -> 'standing' -> 'items') = 'array' then
        new.data := jsonb_set(new.data, '{standing,items}',
          private.price_lines(new.farm_id, new.data -> 'standing' -> 'items', had -> 'standing' -> 'items', null));
      end if;
    end if;
  end if;

  new.seq := nextval('public.records_seq');
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
revoke execute on function public.records_before_write() from public, anon, authenticated;

-- ---------- photo files ----------

create function private.can_remove_photo(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  farm text := split_part(path, '/', 1);
begin
  if farm !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return private.is_farm_owner(farm::uuid);
end;
$$;
revoke execute on function private.can_remove_photo(text) from public, anon;
grant execute on function private.can_remove_photo(text) to authenticated;

drop policy "farm members remove photos" on storage.objects;
create policy "owners remove photos" on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and private.can_remove_photo(name));
