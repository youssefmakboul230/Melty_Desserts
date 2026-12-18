-- First-party site analytics (visitors, sessions, sources, products, funnel, live activity). ADDITIVE ONLY: two new tables and four functions.
--
-- Privacy by design:
--   * Only recorded after the visitor accepts the cookie banner (enforced in the browser) and never when "Do Not Track" / Global Privacy Control is on.
--   * No IP address, no browser string, no name/phone/email is stored. The visitor id is a random value created in the visitor's own browser.
--   * Country is the two-letter code Cloudflare provides. Events older than 180 days are deleted by the daily maintenance run.
--   * Both tables have RLS on with NO policies: only the server (service role) can read or write them. The dashboard reads them through site_analytics().
-- event_id is UNIQUE, so a retried or double-sent batch can never count twice.

create table public.site_events (
  id bigint generated always as identity primary key,
  event_id text not null unique check (length(event_id) between 8 and 64),
  created_at timestamptz not null default now(),
  visitor_id text not null check (length(visitor_id) between 8 and 64),
  session_id text not null check (length(session_id) between 8 and 64),
  event text not null check (event in ('page_view', 'product_view', 'search', 'add_to_cart', 'remove_from_cart', 'begin_checkout', 'order_placed')),
  path text check (length(path) <= 200),
  product text check (length(product) <= 120),
  item_id text check (length(item_id) <= 64),
  order_number text check (length(order_number) <= 40),
  source text check (length(source) <= 80),
  medium text check (length(medium) <= 60),
  campaign text check (length(campaign) <= 100),
  first_source text check (length(first_source) <= 80),
  first_medium text check (length(first_medium) <= 60),
  first_campaign text check (length(first_campaign) <= 100),
  referrer_host text check (length(referrer_host) <= 100),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  country text check (length(country) = 2),
  lang text check (length(lang) = 2)
);
create index site_events_created_idx on public.site_events (created_at);
create index site_events_session_idx on public.site_events (session_id);
create index site_events_visitor_idx on public.site_events (visitor_id, created_at);
create index site_events_event_idx on public.site_events (event, created_at);

-- One row per open session, refreshed by a light heartbeat. Powers "visitors right now". Cleared after a day.
create table public.site_live (
  session_id text primary key check (length(session_id) between 8 and 64),
  visitor_id text not null check (length(visitor_id) between 8 and 64),
  path text check (length(path) <= 200),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  country text check (length(country) = 2),
  last_seen timestamptz not null default now()
);
create index site_live_seen_idx on public.site_live (last_seen);

alter table public.site_events enable row level security;
alter table public.site_live enable row level security;
revoke all on public.site_events, public.site_live from public, anon, authenticated;
grant select, insert, delete on public.site_events to service_role;
grant select, insert, update, delete on public.site_live to service_role;
grant usage, select on sequence public.site_events_id_seq to service_role;
-- No policies on purpose.

-- The whole dashboard in one call. Days are Cairo calendar days. p_from is inclusive, p_to exclusive.
create function public.site_analytics(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'invalid range'; end if;

  with ev as (select * from public.site_events where created_at >= p_from and created_at < p_to),
  sess as (
    select session_id,
           (array_agg(visitor_id order by created_at))[1] visitor_id,
           min(created_at) started,
           count(*) filter (where event = 'page_view') pages,
           count(*) n,
           coalesce((array_agg(source order by created_at))[1], 'direct') source,
           coalesce((array_agg(medium order by created_at))[1], 'none') medium,
           (array_agg(campaign order by created_at) filter (where campaign is not null))[1] campaign,
           (array_agg(device order by created_at))[1] device,
           (array_agg(country order by created_at))[1] country,
           (array_agg(lang order by created_at))[1] lang,
           (array_agg(referrer_host order by created_at) filter (where referrer_host is not null))[1] referrer_host,
           bool_or(event = 'product_view') pv, bool_or(event = 'add_to_cart') atc,
           bool_or(event = 'begin_checkout') bc, bool_or(event = 'order_placed') op
      from ev group by session_id),
  vis as (
    select visitor_id, count(*) sessions,
           (array_agg(first_source order by created_at) filter (where first_source is not null))[1] first_source,
           (array_agg(first_medium order by created_at) filter (where first_medium is not null))[1] first_medium,
           not exists (select 1 from public.site_events o where o.visitor_id = ev.visitor_id and o.created_at < p_from) is_new
      from ev group by visitor_id),
  orders_in as (
    select distinct on (e.order_number) e.order_number, e.session_id, o.total
      from ev e join public.orders o on o.order_number = e.order_number and o.source = 'WEBSITE' and o.status <> 'CANCELLED'
     where e.event = 'order_placed' order by e.order_number, e.created_at),
  days as (select (d at time zone 'Africa/Cairo')::date as day from generate_series(
      date_trunc('day', p_from at time zone 'Africa/Cairo'), date_trunc('day', (p_to - interval '1 second') at time zone 'Africa/Cairo'), interval '1 day') d)
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'visitors', (select count(*) from vis), 'sessions', (select count(*) from sess),
        'pageviews', coalesce((select sum(pages) from sess), 0),
        'bounces', (select count(*) from sess where n <= 1),
        'new_visitors', (select count(*) from vis where is_new), 'returning_visitors', (select count(*) from vis where not is_new),
        'orders', (select count(*) from orders_in), 'revenue', coalesce((select sum(total) from orders_in), 0))),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', to_char(d.day, 'YYYY-MM-DD'),
        'visitors', (select count(distinct e.visitor_id) from ev e where (e.created_at at time zone 'Africa/Cairo')::date = d.day),
        'sessions', (select count(distinct e.session_id) from ev e where (e.created_at at time zone 'Africa/Cairo')::date = d.day),
        'pageviews', (select count(*) from ev e where e.event = 'page_view' and (e.created_at at time zone 'Africa/Cairo')::date = d.day),
        'orders', (select count(*) from orders_in oi join ev e on e.session_id = oi.session_id and e.event = 'order_placed' and e.order_number = oi.order_number and (e.created_at at time zone 'Africa/Cairo')::date = d.day)
      ) order by d.day) from days d), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (
        select jsonb_build_object('source', s.source, 'medium', s.medium, 'sessions', count(*), 'visitors', count(distinct s.visitor_id),
          'carts', count(*) filter (where s.atc), 'checkouts', count(*) filter (where s.bc), 'orders', count(*) filter (where s.op),
          'revenue', coalesce(sum((select sum(oi.total) from orders_in oi where oi.session_id = s.session_id)), 0)) x
          from sess s group by s.source, s.medium order by count(*) desc limit 30) q), '[]'::jsonb),
    'first_touch', coalesce((select jsonb_agg(x order by (x->>'visitors')::int desc) from (
        select jsonb_build_object('source', coalesce(first_source, 'direct'), 'medium', coalesce(first_medium, 'none'), 'visitors', count(*)) x
          from vis group by first_source, first_medium order by count(*) desc limit 20) q), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (
        select jsonb_build_object('campaign', s.campaign, 'sessions', count(*), 'orders', count(*) filter (where s.op)) x
          from sess s where s.campaign is not null group by s.campaign order by count(*) desc limit 20) q), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (
        select jsonb_build_object('host', referrer_host, 'sessions', count(*)) x from sess where referrer_host is not null group by referrer_host order by count(*) desc limit 15) q), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(x order by (x->>'views')::int desc) from (
        select jsonb_build_object('path', path, 'views', count(*), 'visitors', count(distinct visitor_id)) x
          from ev where event = 'page_view' and path is not null group by path order by count(*) desc limit 20) q), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(x order by (x->>'views')::int desc, (x->>'carts')::int desc) from (
        select jsonb_build_object('product', product, 'views', count(*) filter (where event = 'product_view'), 'carts', count(*) filter (where event = 'add_to_cart'),
          'removed', count(*) filter (where event = 'remove_from_cart')) x
          from ev where product is not null and event in ('product_view', 'add_to_cart', 'remove_from_cart') group by product order by count(*) desc limit 30) q), '[]'::jsonb),
    'searches', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('term', lower(product), 'n', count(*)) x from ev where event = 'search' and product is not null group by lower(product) order by count(*) desc limit 15) q), '[]'::jsonb),
    'funnel', (select jsonb_build_object('sessions', count(*), 'product_view', count(*) filter (where pv), 'add_to_cart', count(*) filter (where atc),
        'begin_checkout', count(*) filter (where bc), 'order_placed', count(*) filter (where op)) from sess),
    'devices', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (select jsonb_build_object('device', coalesce(device, 'desktop'), 'sessions', count(*)) x from sess group by device) q), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (select jsonb_build_object('country', country, 'sessions', count(*)) x from sess where country is not null group by country order by count(*) desc limit 10) q), '[]'::jsonb),
    'languages', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (select jsonb_build_object('lang', lang, 'sessions', count(*)) x from sess where lang is not null group by lang) q), '[]'::jsonb),
    'visit_counts', (select jsonb_build_object('once', count(*) filter (where sessions = 1), 'twice', count(*) filter (where sessions = 2), 'three_plus', count(*) filter (where sessions >= 3)) from vis)
  ) into r;
  return r;
end $$;
revoke all on function public.site_analytics(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.site_analytics(timestamptz, timestamptz) to service_role;

-- Who is on the site right now (heartbeat in the last 5 minutes) and the latest activity. No identifiers are returned.
create function public.site_live_now() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'active', (select count(*) from public.site_live where last_seen > now() - interval '5 minutes'),
    'pages', coalesce((select jsonb_agg(x) from (select jsonb_build_object('path', path, 'n', count(*)) x from public.site_live
        where last_seen > now() - interval '5 minutes' and path is not null group by path order by count(*) desc limit 8) q), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(x) from (select jsonb_build_object('at', created_at, 'event', event, 'path', path, 'product', product, 'country', country, 'device', device) x
        from public.site_events order by id desc limit 20) q), '[]'::jsonb));
end $$;
revoke all on function public.site_live_now() from public, anon, authenticated;
grant execute on function public.site_live_now() to service_role;

-- Heartbeat: keeps one row per open session fresh.
create function public.site_live_touch(p_session text, p_visitor text, p_path text, p_device text, p_country text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.site_live (session_id, visitor_id, path, device, country, last_seen)
  values (left(p_session, 64), left(p_visitor, 64), left(p_path, 200), case when p_device in ('mobile', 'tablet', 'desktop') then p_device end, case when length(p_country) = 2 then upper(p_country) end, now())
  on conflict (session_id) do update set path = excluded.path, last_seen = now();
end $$;
revoke all on function public.site_live_touch(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.site_live_touch(text, text, text, text, text) to service_role;

-- Retention: run by the daily maintenance job.
create function public.site_analytics_purge(p_days int default 180) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.site_live where last_seen < now() - interval '1 day';
  delete from public.site_events where created_at < now() - make_interval(days => greatest(coalesce(p_days, 180), 30));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.site_analytics_purge(int) from public, anon, authenticated;
grant execute on function public.site_analytics_purge(int) to service_role;
