-- Milestone 8: customer analytics, storage & data management.
-- Files are listed from storage.objects (what really exists); they are only ever DELETED through the Storage API by the
-- server, which then records the deletion here. Orders, payments, proof records and audit history are never removed.

create table public.upload_failures (
  id uuid primary key default gen_random_uuid(),
  bucket text not null check (length(bucket) <= 60),
  source text not null check (length(source) <= 30),
  message text not null check (length(message) <= 300),
  size_bytes bigint,
  created_at timestamptz not null default now()
);
create table public.usage_snapshots (
  day date primary key,
  database_bytes bigint not null,
  storage_bytes bigint not null,
  files int not null
);
alter table public.upload_failures enable row level security;
alter table public.usage_snapshots enable row level security;
revoke all on public.upload_failures, public.usage_snapshots from public, anon, authenticated;
grant select on public.upload_failures, public.usage_snapshots to authenticated;
grant select, insert, delete on public.upload_failures to service_role;
grant select, insert, update on public.usage_snapshots to service_role;
create policy upload_failures_read on public.upload_failures for select to authenticated using ((select public.has_permission('storage.view')));
create policy usage_read on public.usage_snapshots for select to authenticated using ((select public.has_permission('storage.view')));

insert into public.business_settings (key, value, is_public, is_sensitive, description) values
 ('segments', '{"new_days":30,"frequent_orders":3,"frequent_days":90,"high_spend":2000,"vip_orders":5,"vip_spend":3000,"at_risk_days":45,"inactive_days":90}', false, false, 'Customer segmentation rules')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------------------------------
-- Every stored file with what it is attached to and whether it must be kept.
-- keep_reason is set for payment evidence that is not settled yet; such files can never be deleted from the app.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.storage_files_all() returns table (
  bucket text, path text, category text, size_bytes bigint, mime text, created_at timestamptz,
  used_by text, order_id uuid, order_number text, keep_reason text, excluded boolean, settled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id,
         o.name,
         case o.bucket_id when 'product-images' then 'product_image' when 'payment-proofs' then 'payment_proof'
                          when 'customer-uploads' then 'customer_upload' when 'brand-assets' then 'brand_asset' else 'other' end,
         coalesce((o.metadata ->> 'size')::bigint, 0),
         o.metadata ->> 'mimetype',
         o.created_at,
         case when pi.id is not null then case when pr.status = 'ARCHIVED' then 'archived_product' else 'product' end
              when cat.id is not null then 'category'
              when pp.id is not null then 'payment'
              when wm.id is not null then 'chat' end,
         ord.id,
         ord.order_number,
         case
           when pp.id is not null and pp.status = 'SUBMITTED' then 'under_review'
           when pp.id is not null and ord.payment_status = 'REFUND_REVIEW' then 'refund_review'
           when pp.id is not null and ord.status in ('AWAITING_PAYMENT', 'AWAITING_PAYMENT_VERIFICATION') then 'awaiting_payment'
           when pp.id is not null and ord.payment_status = 'REJECTED' and ord.status <> 'CANCELLED' then 'awaiting_resubmission'
           when conv.needs_human then 'open_conversation'
         end,
         coalesce(r.exclude_from_cleanup, false),
         coalesce(pp.reviewed_at, o.created_at)
    from storage.objects o
    left join lateral (select x.id, x.product_id from public.product_images x where o.bucket_id = 'product-images' and x.storage_path = o.name limit 1) pi on true
    left join public.products pr on pr.id = pi.product_id
    left join lateral (select x.id from public.categories x where o.bucket_id = 'product-images' and x.image_path = o.name limit 1) cat on true
    left join lateral (select x.id, x.status, x.order_id, x.reviewed_at from public.payment_proofs x
                        where x.storage_bucket = o.bucket_id and x.storage_path = o.name limit 1) pp on true
    left join lateral (select x.id, x.order_id, x.conversation_id from public.whatsapp_messages x
                        where x.storage_bucket = o.bucket_id and x.storage_path = o.name limit 1) wm on true
    left join public.whatsapp_conversations conv on conv.id = wm.conversation_id
    left join public.orders ord on ord.id = coalesce(pp.order_id, wm.order_id)
    left join public.storage_file_records r on r.bucket = o.bucket_id and r.path = o.name
$$;
revoke all on function public.storage_files_all() from public, anon, authenticated;
grant execute on function public.storage_files_all() to service_role;

-- Files whose retention period has passed. p_preview also lists categories whose rule is still switched off.
create function public.retention_candidates(p_preview boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_trusted_context() or public.has_permission('storage.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by x.created_at) from (
      select f.bucket, f.path, f.category, f.size_bytes, f.created_at, f.order_number, r.retention_days, r.enabled
        from public.storage_files_all() f
        join public.storage_retention_rules r on r.category = f.category
       where (r.enabled or p_preview)
         and f.keep_reason is null and not f.excluded
         and f.settled_at < now() - make_interval(days => r.retention_days)
       order by f.created_at limit 500) x), '[]'::jsonb);
end $$;
revoke all on function public.retention_candidates(boolean) from public, anon;
grant execute on function public.retention_candidates(boolean) to authenticated, service_role;

-- Staff list/search of stored files.
create function public.storage_browse(p_category text, p_search text, p_from date, p_to date, p_sort text, p_offset int, p_limit int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not (public.is_trusted_context() or public.has_permission('storage.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  with f as (
    select * from public.storage_files_all() f
     where (coalesce(p_category, '') = '' or f.category = p_category)
       and (coalesce(p_search, '') = '' or position(lower(p_search) in lower(f.path || ' ' || coalesce(f.order_number, ''))) > 0)
       and (p_from is null or f.created_at >= p_from)
       and (p_to is null or f.created_at < p_to + 1)),
  page as (
    select * from f
     order by case when p_sort = 'size' then f.size_bytes end desc nulls last,
              case when p_sort = 'old' then f.created_at end asc nulls last,
              f.created_at desc
     offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 40), 1), 200))
  select jsonb_build_object('total', (select count(*) from f), 'bytes', (select coalesce(sum(size_bytes), 0) from f),
                            'files', coalesce((select jsonb_agg(to_jsonb(page)) from page), '[]'::jsonb)) into r;
  return r;
end $$;
revoke all on function public.storage_browse(text, text, date, date, text, int, int) from public, anon;
grant execute on function public.storage_browse(text, text, date, date, text, int, int) to authenticated, service_role;

create function public.storage_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not (public.is_trusted_context() or public.has_permission('storage.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'categories', coalesce((select jsonb_agg(x order by x.bytes desc) from (
        select category, count(*) as files, sum(size_bytes) as bytes from public.storage_files_all() group by category) x), '[]'::jsonb),
    'tables', coalesce((select jsonb_agg(x) from (
        select c.relname as name, pg_total_relation_size(c.oid) as bytes, greatest(c.reltuples, 0)::bigint as approx_rows
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' order by pg_total_relation_size(c.oid) desc limit 8) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated, service_role;

-- Called by the server AFTER the Storage API confirmed the object is gone. Keeps every business record.
create function public.record_file_deletions(p_files jsonb, p_method text, p_reason text, p_run uuid, p_actor uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_bucket text; v_path text; n int := 0; v_order uuid; v_product uuid;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    v_bucket := f ->> 'bucket'; v_path := f ->> 'path';
    v_order := (select order_id from public.payment_proofs where storage_bucket = v_bucket and storage_path = v_path limit 1);
    update public.payment_proofs set storage_path = null, file_deleted_at = now() where storage_bucket = v_bucket and storage_path = v_path;
    update public.whatsapp_messages set storage_path = null, storage_bucket = null where storage_bucket = v_bucket and storage_path = v_path;
    if v_bucket = 'product-images' then
      with gone as (delete from public.product_images where storage_path = v_path returning product_id, is_primary)
      select product_id into v_product from gone where is_primary limit 1;
      if v_product is not null then          -- the product keeps a main photo if it has another one
        update public.product_images set is_primary = true
         where id = (select id from public.product_images where product_id = v_product order by display_order, created_at limit 1);
      end if;
      update public.categories set image_path = null where image_path = v_path;
    end if;
    update public.storage_file_records set deleted_at = now() where bucket = v_bucket and path = v_path;
    insert into public.storage_deletion_logs (bucket, path, category, size_bytes, order_id, method, reason, deleted_by, run_id)
    values (v_bucket, v_path, f ->> 'category', (f ->> 'size_bytes')::bigint, v_order, p_method, left(p_reason, 300),
            (select id from public.profiles where id = p_actor), p_run);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.record_file_deletions(jsonb, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_file_deletions(jsonb, text, text, uuid, uuid) to service_role;

create function public.set_file_exclusion(p_bucket text, p_path text, p_excluded boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_permission('storage.configure') then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.storage_file_records (bucket, path, category, size_bytes, mime_type, exclude_from_cleanup)
  select f.bucket, f.path, f.category, f.size_bytes, f.mime, p_excluded from public.storage_files_all() f where f.bucket = p_bucket and f.path = p_path
  on conflict (bucket, path) do update set exclude_from_cleanup = excluded.exclude_from_cleanup;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
end $$;
revoke all on function public.set_file_exclusion(text, text, boolean) from public, anon;
grant execute on function public.set_file_exclusion(text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Database cleanup: only temporary / operational rows. Financial, order, verification, stock, loyalty and audit data are
-- not listed here and cannot be removed by this function. p_execute = false only counts.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.database_cleanup(p_execute boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_events int; v_notes int; v_fail int; v_carts int; v_run uuid;
begin
  if not public.has_permission('database.cleanup') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not p_execute then
    select count(*) into v_events from public.whatsapp_webhook_events where processed_at is not null and received_at < now() - interval '30 days';
    select count(*) into v_notes from public.notifications n left join public.orders o on o.id = n.order_id
      where n.status in ('SENT', 'SKIPPED') and n.created_at < now() - interval '90 days' and (o.id is null or o.status in ('DELIVERED', 'CANCELLED'));
    select count(*) into v_fail from public.upload_failures where created_at < now() - interval '90 days';
    select count(*) into v_carts from public.carts where updated_at < now() - interval '60 days';
  else
    delete from public.whatsapp_webhook_events where processed_at is not null and received_at < now() - interval '30 days';
    get diagnostics v_events = row_count;
    delete from public.notifications n where n.status in ('SENT', 'SKIPPED') and n.created_at < now() - interval '90 days'
      and not exists (select 1 from public.orders o where o.id = n.order_id and o.status not in ('DELIVERED', 'CANCELLED'));
    get diagnostics v_notes = row_count;
    delete from public.upload_failures where created_at < now() - interval '90 days';
    get diagnostics v_fail = row_count;
    delete from public.carts where updated_at < now() - interval '60 days';
    get diagnostics v_carts = row_count;
    insert into public.cleanup_runs (kind, trigger_source, status, finished_at, triggered_by, rows_affected, details)
    values ('DATABASE', 'MANUAL', 'SUCCEEDED', now(), (select id from public.profiles where id = auth.uid()), v_events + v_notes + v_fail + v_carts,
            jsonb_build_object('webhook_events', v_events, 'notifications', v_notes, 'upload_failures', v_fail, 'carts', v_carts))
    returning id into v_run;
    insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, new_data)
    values (auth.uid(), auth.role(), 'INSERT', 'cleanup_runs', v_run::text, jsonb_build_object('rows', v_events + v_notes + v_fail + v_carts));
  end if;
  return jsonb_build_object('webhook_events', v_events, 'notifications', v_notes, 'upload_failures', v_fail, 'carts', v_carts);
end $$;
revoke all on function public.database_cleanup(boolean) from public, anon;
grant execute on function public.database_cleanup(boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Customer analytics. "Sales" = confirmed or further and not refunded (same definition as the business reports).
-- Lifetime value = money from products after all discounts, over every sale so far (no delivery fees, no forecasting).
-- ---------------------------------------------------------------------------------------------------------------------
create function public.customer_stats(p_customer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('analytics.view') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x) from (
      select c.id, c.full_name as name, c.phone,
             count(o.id) as orders,
             sum(o.total) as spent,
             sum(o.subtotal - o.discount - o.loyalty_discount) as lifetime_value,
             min(o.created_at) as first_order,
             max(o.created_at) as last_order,
             count(o.id) filter (where o.created_at >= now() - make_interval(days => coalesce(
                 (select (value ->> 'frequent_days')::int from public.business_settings where key = 'segments'), 90))) as recent_orders
        from public.customers c
        join public.orders o on o.customer_id = c.id and public.is_sale(o)
       where p_customer is null or c.id = p_customer
       group by c.id
       order by sum(o.total) desc
       limit 5000) x), '[]'::jsonb);
end $$;
revoke all on function public.customer_stats(uuid) from public, anon;
grant execute on function public.customer_stats(uuid) to authenticated;

create function public.purchase_timing(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.has_permission('analytics.view') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  with s as (
    select o.created_at at time zone 'Africa/Cairo' as at, o.total from public.orders o
     where public.is_sale(o) and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to)
  select jsonb_build_object(
    'orders', (select count(*) from s),
    'weekdays', coalesce((select jsonb_agg(x order by x.day) from (select extract(dow from at)::int as day, count(*) as orders from s group by 1) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(x order by x.hour) from (select extract(hour from at)::int as hour, count(*) as orders from s group by 1) x), '[]'::jsonb),
    'months', coalesce((select jsonb_agg(x order by x.month) from (
        select to_char(o.created_at at time zone 'Africa/Cairo', 'YYYY-MM') as month, count(*) as orders, sum(o.total) as total
          from public.orders o where public.is_sale(o) and o.created_at > now() - interval '24 months' group by 1) x), '[]'::jsonb),
    'history_days', coalesce((select (current_date - min((o.created_at at time zone 'Africa/Cairo')::date)) from public.orders o where public.is_sale(o)), 0)
  ) into r;
  return r;
end $$;
revoke all on function public.purchase_timing(date, date) from public, anon;
grant execute on function public.purchase_timing(date, date) to authenticated;
