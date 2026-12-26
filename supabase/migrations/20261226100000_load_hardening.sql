-- Found in the pre-launch load and security review. ADDITIVE: no table, column or row is removed.
--
-- 1. Anyone can send analytics events (that is how the page counts visits). A flood of invented events could fill the free 500 MB database,
--    and a full database is read-only: no more orders. Events now stop at a ceiling, and the daily purge keeps the table below it.
-- 2. The per-visitor limiter deleted every expired row of everybody on each call, reading the whole table and making simultaneous
--    customers wait for each other. It now removes a few at a time and skips rows somebody else is removing.

create function public.stop_when_full() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- reltuples is the planner's row estimate: free to read, kept current by autovacuum
  if (select reltuples from pg_catalog.pg_class where oid = tg_relid) > tg_argv[0]::real then return null; end if;
  return new;
end $$;
revoke all on function public.stop_when_full() from public, anon, authenticated;

create trigger site_events_ceiling before insert on public.site_events for each row execute function public.stop_when_full('400000');
create trigger site_live_ceiling before insert on public.site_live for each row execute function public.stop_when_full('50000');

create or replace function public.site_analytics_purge(p_days int default 180) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; m int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.site_events where created_at < now() - make_interval(days => greatest(coalesce(p_days, 180), 30));
  get diagnostics n = row_count;
  -- the newest 300,000 events are kept
  delete from public.site_events where id <= (select id from public.site_events order by id desc offset 300000 limit 1);
  get diagnostics m = row_count;
  delete from public.site_live where last_seen < now() - interval '1 day';
  return n + m;
end $$;

create index rate_hits_created_idx on public.rate_hits (created_at);

create or replace function public.take_rate_slot(p_action text, p_key text, p_max int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_action || p_key));       -- parallel requests cannot slip past the count
  delete from public.rate_hits where ctid = any (array(
    select ctid from public.rate_hits where created_at < now() - interval '1 day' order by created_at limit 20 for update skip locked));
  select count(*) into n from public.rate_hits
   where action = p_action and key = p_key and created_at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then return false; end if;
  insert into public.rate_hits (action, key) values (p_action, p_key);
  return true;
end $$;
