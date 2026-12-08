-- Milestone 9: a small per-visitor limit for actions anyone can call (ordering, sign-in, password reset, order tracking).
-- Only a keyed hash of the address is stored, and rows disappear after a day.
create table public.rate_hits (
  action text not null check (length(action) <= 40),
  key text not null check (length(key) <= 80),
  created_at timestamptz not null default now()
);
create index rate_hits_idx on public.rate_hits (action, key, created_at);
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from public, anon, authenticated;

create function public.take_rate_slot(p_action text, p_key text, p_max int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_action || p_key));       -- parallel requests cannot slip past the count
  delete from public.rate_hits where created_at < now() - interval '1 day';
  select count(*) into n from public.rate_hits
   where action = p_action and key = p_key and created_at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then return false; end if;
  insert into public.rate_hits (action, key) values (p_action, p_key);
  return true;
end $$;
revoke all on function public.take_rate_slot(text, text, int, int) from public, anon, authenticated;
grant execute on function public.take_rate_slot(text, text, int, int) to service_role;
