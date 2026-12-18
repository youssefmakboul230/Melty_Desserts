-- Meta Conversions API (server-side Purchase events). ADDITIVE ONLY: two new tables and a few functions; no existing table is changed.
--
-- Event policy (also in docs/META-TRACKING.md):
--   Cash on Delivery : one Purchase when the website order is created.
--   InstaPay         : one Purchase when staff CONFIRM the payment (payment_status becomes PAID), never on order creation or on a receipt upload.
-- The trigger only inserts an outbox row. The server sends it afterwards, so Meta being down can never block or break an order.
-- (order_id, event_name) is UNIQUE, so one order can never produce two Purchases however often a status changes or a request is retried.

create table public.meta_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  event_name text not null check (event_name in ('Purchase')),
  event_id text not null check (length(event_id) between 8 and 80),     -- shared with the browser copy so Meta de-duplicates
  event_time timestamptz not null default now(),
  status text not null default 'PENDING' check (status in ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED')),
  attempts int not null default 0,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  last_error text check (length(last_error) <= 200),                     -- a short code only, never a response body
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (order_id, event_name),
  unique (event_id)
);
create index meta_events_due_idx on public.meta_events (created_at) where status in ('PENDING', 'FAILED', 'SENDING');

-- What Meta needs to match the visitor, kept only for orders where the visitor ACCEPTED tracking.
-- IP and browser are wiped as soon as the event is delivered or skipped.
create table public.order_tracking_context (
  order_id uuid primary key references public.orders(id) on delete cascade,
  consent boolean not null,
  fbp text check (length(fbp) <= 120),
  fbc text check (length(fbc) <= 200),
  client_ip text check (length(client_ip) <= 64),
  client_user_agent text check (length(client_user_agent) <= 400),
  source_url text check (length(source_url) <= 500),
  created_at timestamptz not null default now()
);

alter table public.meta_events enable row level security;
alter table public.order_tracking_context enable row level security;
revoke all on public.meta_events, public.order_tracking_context from public, anon, authenticated;
grant select, insert, update on public.meta_events to service_role;
grant select, insert, update, delete on public.order_tracking_context to service_role;
-- No policies on purpose: only the server (service role) can read or write these tables.

create function public.orders_enqueue_meta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'WEBSITE' and (
       (tg_op = 'INSERT' and new.payment_method = 'COD')
    or (tg_op = 'UPDATE' and new.payment_method = 'INSTAPAY' and new.payment_status = 'PAID' and old.payment_status is distinct from 'PAID')) then
    insert into public.meta_events (order_id, event_name, event_id) values (new.id, 'Purchase', 'purchase_' || new.order_number) on conflict do nothing;
  end if;
  return null;
exception when others then
  return null;      -- tracking must never stop an order
end $$;
revoke all on function public.orders_enqueue_meta() from public, anon, authenticated;
create trigger orders_meta after insert or update on public.orders for each row execute function public.orders_enqueue_meta();

-- A worker takes up to p_limit due events. SKIP LOCKED: the cron run and the order that just happened never take the same row.
-- A row stuck in SENDING for 5 minutes (crashed worker) is taken again. Events older than 48 hours are skipped, not sent.
create function public.claim_meta_events(p_limit int default 10) returns setof public.meta_events
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.meta_events set status = 'SKIPPED', last_error = 'stale' where status in ('PENDING', 'FAILED', 'SENDING') and created_at < now() - interval '48 hours';
  return query
  with c as (
    select id from public.meta_events
     where attempts < 5 and (
       (status in ('PENDING', 'FAILED') and coalesce(next_attempt_at, created_at) <= now())
       or (status = 'SENDING' and claimed_at < now() - interval '5 minutes'))
     order by created_at limit greatest(1, least(coalesce(p_limit, 10), 25)) for update skip locked)
  update public.meta_events e set status = 'SENDING', claimed_at = now(), attempts = e.attempts + 1
    from c where e.id = c.id returning e.*;
end $$;
revoke all on function public.claim_meta_events(int) from public, anon, authenticated;
grant execute on function public.claim_meta_events(int) to service_role;

-- Records the outcome. SENT / SKIPPED wipe the IP and browser. RETRY backs off 1, 4, 16, 64 minutes and fails for good after 5 attempts.
-- WAIT gives the row back without counting the attempt (used while the order's tracking context is still being saved).
create function public.finish_meta_event(p_id uuid, p_result text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.meta_events;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_result not in ('SENT', 'SKIPPED', 'RETRY', 'WAIT') then raise exception 'invalid result'; end if;
  select * into e from public.meta_events where id = p_id for update;
  if not found or e.status in ('SENT', 'SKIPPED') then return; end if;
  if p_result = 'SENT' then
    update public.meta_events set status = 'SENT', sent_at = now(), last_error = null where id = p_id;
  elsif p_result = 'SKIPPED' then
    update public.meta_events set status = 'SKIPPED', last_error = left(coalesce(p_error, 'skipped'), 200) where id = p_id;
  elsif p_result = 'WAIT' then
    update public.meta_events set status = 'PENDING', attempts = greatest(attempts - 1, 0), next_attempt_at = now() + interval '1 minute' where id = p_id;
  else
    update public.meta_events set status = case when e.attempts >= 5 then 'FAILED' else 'PENDING' end, last_error = left(coalesce(p_error, 'error'), 200),
           next_attempt_at = now() + make_interval(mins => power(4, greatest(e.attempts - 1, 0))::int) where id = p_id;
  end if;
  if p_result in ('SENT', 'SKIPPED') or (p_result = 'RETRY' and e.attempts >= 5) then
    update public.order_tracking_context set client_ip = null, client_user_agent = null where order_id = e.order_id;
  end if;
end $$;
revoke all on function public.finish_meta_event(uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_meta_event(uuid, text, text) to service_role;

-- Called by the server right after an order is placed, only when the visitor accepted tracking.
create function public.save_order_tracking(p_order uuid, p_consent boolean, p_fbp text, p_fbc text, p_ip text, p_ua text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.order_tracking_context (order_id, consent, fbp, fbc, client_ip, client_user_agent, source_url)
  values (p_order, coalesce(p_consent, false), left(nullif(p_fbp, ''), 120), left(nullif(p_fbc, ''), 200), left(nullif(p_ip, ''), 64), left(nullif(p_ua, ''), 400), left(nullif(p_url, ''), 500))
  on conflict (order_id) do nothing;
end $$;
revoke all on function public.save_order_tracking(uuid, boolean, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_order_tracking(uuid, boolean, text, text, text, text, text) to service_role;

-- Everything the sender needs for one event, taken from the database (the value is the real order total, never a browser number).
create function public.meta_event_payload(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'event_id', e.event_id, 'event_name', e.event_name, 'event_time', extract(epoch from e.event_time)::bigint, 'age_seconds', extract(epoch from now() - e.created_at)::int,
    'order', jsonb_build_object('number', o.order_number, 'total', o.total, 'status', o.status, 'name', o.customer_name, 'phone', o.phone, 'locale', o.customer_locale),
    'items', coalesce((select jsonb_agg(jsonb_build_object('variant_id', i.variant_id, 'qty', i.quantity)) from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'ctx', (select to_jsonb(c) - 'order_id' - 'created_at' from public.order_tracking_context c where c.order_id = o.id))
  into r from public.meta_events e join public.orders o on o.id = e.order_id where e.id = p_id;
  return r;
end $$;
revoke all on function public.meta_event_payload(uuid) from public, anon, authenticated;
grant execute on function public.meta_event_payload(uuid) to service_role;
