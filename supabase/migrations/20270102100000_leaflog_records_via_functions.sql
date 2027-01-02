-- Part 2 of hiding prices from helpers: phones no longer read or write the records table directly,
-- only through pull_records() and push_records() (part 1), which leave prices out for helpers and
-- check every change. Apply only once every phone runs an app version that uses them (January 2027):
-- older versions stop syncing until they are reopened and update.
-- The record counts the Cloud screen shows still work: they read no record contents.

revoke select, insert, update on public.records from authenticated;
grant select (farm_id, tbl, id, updated_at, deleted, seq) on public.records to authenticated;
