-- Milestone 5B: offers (automatic discounts), bundles, expenses, and finance/sales reports.

-- ---------------------------------------------------------------------------------------------------------------------
-- Offers: a percentage off the whole site, one category or one product, between optional dates. Best offer wins; offers never stack
-- with each other and never go below the size's own sale price. Public rows are readable (the storefront shows the price).
-- ---------------------------------------------------------------------------------------------------------------------
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  name_en text not null check (length(btrim(name_en)) between 1 and 120),
  name_ar text not null check (length(btrim(name_ar)) between 1 and 120),
  scope text not null check (scope in ('ALL', 'CATEGORY', 'PRODUCT')),
  category_id uuid references public.categories(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  percent numeric(5,2) not null check (percent > 0 and percent <= 90),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((scope = 'ALL' and category_id is null and product_id is null)
      or (scope = 'CATEGORY' and category_id is not null and product_id is null)
      or (scope = 'PRODUCT' and product_id is not null and category_id is null)),
  check (starts_at is null or ends_at is null or ends_at > starts_at)
);
create index offers_active_idx on public.offers(is_active, starts_at, ends_at);
create trigger offers_updated before update on public.offers for each row execute function public.set_updated_at();
create trigger audit_offers after insert or update or delete on public.offers for each row execute function public.audit_row_change();
alter table public.offers enable row level security;
grant select on public.offers to anon, authenticated;
grant insert, update, delete on public.offers to authenticated;
create policy offers_public_read on public.offers for select to anon, authenticated
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));
create policy offers_staff_read on public.offers for select to authenticated using ((select public.has_permission('catalog.view')));
create policy offers_write on public.offers for all to authenticated
  using ((select public.has_permission('catalog.manage'))) with check ((select public.has_permission('catalog.manage')));

create function public.offer_percent(p_product uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(max(o.percent), 0) from public.offers o
   where o.is_active and (o.starts_at is null or o.starts_at <= now()) and (o.ends_at is null or o.ends_at > now())
     and (o.scope = 'ALL'
          or (o.scope = 'PRODUCT' and o.product_id = p_product)
          or (o.scope = 'CATEGORY' and exists (select 1 from public.product_categories pc where pc.product_id = p_product and pc.category_id = o.category_id)));
$$;
revoke all on function public.offer_percent(uuid) from public, anon, authenticated;

create or replace function public.compute_quote(p_items jsonb, p_zone uuid, p_code text default null, p_lat numeric default null, p_lng numeric default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r record; z record; dc record;
  v_lines jsonb := '[]'::jsonb;
  v_issues jsonb := '[]'::jsonb;
  v_sub numeric(10,2) := 0;
  v_fee numeric(10,2) := 0;
  v_disc numeric(10,2) := 0;
  v_unit numeric(10,2);
  v_pct numeric;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_applied text;
  v_zone jsonb := 'null'::jsonb;
  v_cfg jsonb;
  v_km numeric;
  v_slat numeric; v_slng numeric;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'TOO_MANY_LINES' using errcode = 'P0001'; end if;

  for r in
    select (e ->> 'variant_id')::uuid as vid, sum((e ->> 'qty')::int)::int as qty
    from jsonb_array_elements(p_items) e group by 1 order by 1
  loop
    if r.qty < 1 or r.qty > 99 then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'QTY_LIMIT'));
      continue;
    end if;
    select v.id, v.product_id, v.sku, v.label_en, v.label_ar, v.price, v.sale_price, i.quantity,
           (select name from public.product_translations t where t.product_id = p.id and t.locale = 'en') as name_en,
           (select name from public.product_translations t where t.product_id = p.id and t.locale = 'ar') as name_ar
      into z
      from public.product_variants v
      join public.products p on p.id = v.product_id and p.status = 'ACTIVE'
      join public.inventory i on i.variant_id = v.id
     where v.id = r.vid and v.is_active;
    if not found then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'UNAVAILABLE'));
      continue;
    end if;
    -- the customer pays the best of: list price, the size's own sale price, or the best active offer (offers do not stack)
    v_pct := public.offer_percent(z.product_id);
    v_unit := least(case when z.sale_price is not null and z.sale_price < z.price then z.sale_price else z.price end,
                    case when v_pct > 0 then round(z.price * (100 - v_pct) / 100, 2) else z.price end);
    if z.quantity < r.qty then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'INSUFFICIENT_STOCK', 'available', z.quantity));
    end if;
    v_sub := v_sub + v_unit * r.qty;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', z.id, 'product_id', z.product_id, 'sku', z.sku,
      'name_en', coalesce(z.name_en, z.name_ar, z.sku), 'name_ar', coalesce(z.name_ar, z.name_en, z.sku),
      'label_en', z.label_en, 'label_ar', z.label_ar, 'unit_price', v_unit, 'qty', r.qty, 'line_total', v_unit * r.qty));
  end loop;

  select value into v_cfg from public.business_settings where key = 'delivery_pricing';
  if coalesce(v_cfg ->> 'mode', 'ZONE') = 'DISTANCE' then
    -- Price by straight-line distance from the shop to the customer's pin: base + per_km * km (rounded to whole EGP).
    v_slat := nullif(v_cfg ->> 'shop_lat', '')::numeric;
    v_slng := nullif(v_cfg ->> 'shop_lng', '')::numeric;
    if v_slat is null or v_slng is null then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'DELIVERY_NOT_CONFIGURED'));
    elsif p_lat is null or p_lng is null then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'LOCATION_REQUIRED'));
    elsif p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'LOCATION_INVALID'));
    else
      v_km := round((6371 * 2 * asin(least(1, sqrt(
                power(sin(radians(p_lat - v_slat) / 2), 2) + cos(radians(v_slat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - v_slng) / 2), 2)
              ))))::numeric, 2);
      if nullif(v_cfg ->> 'max_km', '') is not null and v_km > (v_cfg ->> 'max_km')::numeric then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'OUT_OF_RANGE', 'max_km', (v_cfg ->> 'max_km')::numeric, 'distance_km', v_km));
      else
        v_fee := greatest(coalesce(nullif(v_cfg ->> 'min_fee', '')::numeric, 0),
                          round(coalesce(nullif(v_cfg ->> 'base_fee', '')::numeric, 0) + coalesce(nullif(v_cfg ->> 'per_km', '')::numeric, 0) * v_km));
        if nullif(v_cfg ->> 'free_from', '') is not null and v_sub >= (v_cfg ->> 'free_from')::numeric then v_fee := 0; end if;
        v_zone := jsonb_build_object('id', null, 'name_en', 'By distance (' || v_km || ' km)', 'name_ar', 'حسب المسافة (' || v_km || ' كم)',
          'fee', v_fee, 'free_delivery_threshold', nullif(v_cfg ->> 'free_from', '')::numeric, 'distance_km', v_km);
      end if;
    end if;
  elsif p_zone is null then
    v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'ZONE_REQUIRED'));
  else
    select * into z from public.delivery_zones where id = p_zone and is_active;
    if not found then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'ZONE_INVALID'));
    else
      v_fee := case when z.free_delivery_threshold is not null and v_sub >= z.free_delivery_threshold then 0 else z.fee end;
      v_zone := jsonb_build_object('id', z.id, 'name_en', z.name_en, 'name_ar', z.name_ar, 'fee', z.fee,
        'free_delivery_threshold', z.free_delivery_threshold, 'est_minutes_min', z.est_minutes_min, 'est_minutes_max', z.est_minutes_max);
    end if;
  end if;

  if v_code <> '' then
    select * into dc from public.discount_codes where code = v_code;
    if not found or not dc.is_active
       or (dc.starts_at is not null and dc.starts_at > now()) or (dc.ends_at is not null and dc.ends_at <= now())
       or (dc.max_uses is not null and dc.uses >= dc.max_uses) then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'CODE_INVALID'));
    elsif v_sub < dc.min_subtotal then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'CODE_MIN_SUBTOTAL', 'min_subtotal', dc.min_subtotal));
    else
      v_disc := case dc.kind when 'PERCENT' then round(v_sub * dc.value / 100, 2) else dc.value end;
      if dc.max_discount is not null then v_disc := least(v_disc, dc.max_discount); end if;
      v_disc := least(v_disc, v_sub);                 -- a discount can never push the order below zero
      v_applied := dc.code;
    end if;
  end if;

  return jsonb_build_object('lines', v_lines, 'issues', v_issues, 'subtotal', v_sub, 'delivery_fee', v_fee,
    'discount', v_disc, 'total', v_sub + v_fee - v_disc, 'zone', v_zone, 'code', v_applied);
end $$;


-- ---------------------------------------------------------------------------------------------------------------------
-- Bundles: a bundle is a normal product (own price, own stock, normal checkout) plus a list of what is inside.
-- ---------------------------------------------------------------------------------------------------------------------
-- NOTE: a surrogate key on purpose. A composite primary key made of both foreign keys makes PostgREST treat this table as a
-- many-to-many junction between products and product_variants, which makes every products -> product_variants embed ambiguous.
create table public.bundle_items (
  id uuid primary key default gen_random_uuid(),
  bundle_product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  quantity int not null check (quantity between 1 and 99),
  constraint bundle_items_unique unique (bundle_product_id, variant_id)
);
create index bundle_items_variant_idx on public.bundle_items(variant_id);
alter table public.bundle_items enable row level security;
grant select, insert, update, delete on public.bundle_items to authenticated;
create policy bundle_items_read on public.bundle_items for select to authenticated using ((select public.has_permission('catalog.view')));
create policy bundle_items_write on public.bundle_items for all to authenticated
  using ((select public.has_permission('catalog.manage'))) with check ((select public.has_permission('catalog.manage')));

-- ---------------------------------------------------------------------------------------------------------------------
-- Expenses (ads, packaging, courier, ...). Finance only.
-- ---------------------------------------------------------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null default ((now() at time zone 'Africa/Cairo')::date),
  category text not null check (category in ('ADS', 'PACKAGING', 'COURIER', 'INGREDIENTS', 'SALARIES', 'RENT', 'OTHER')),
  amount numeric(12,2) not null check (amount > 0 and amount <= 100000000),
  note text check (note is null or length(note) <= 300),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index expenses_date_idx on public.expenses(spent_on desc);
create trigger expenses_updated before update on public.expenses for each row execute function public.set_updated_at();
create trigger audit_expenses after insert or update or delete on public.expenses for each row execute function public.audit_row_change();
alter table public.expenses enable row level security;
grant select, insert, update, delete on public.expenses to authenticated;
create policy expenses_read on public.expenses for select to authenticated using ((select public.has_permission('finance.view')));
create policy expenses_write on public.expenses for all to authenticated
  using ((select public.has_permission('finance.manage'))) with check ((select public.has_permission('finance.manage')));

-- ---------------------------------------------------------------------------------------------------------------------
-- Reports. "Sales" = orders that are confirmed or beyond (not cancelled, not still waiting for payment), by Cairo day.
-- Items net = subtotal - discount. Delivery fees are shown separately and are not product profit.
-- Cost and profit columns are returned only to people with finance.view.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.report_sales_daily(p_from date, p_to date)
returns table (day date, orders int, items_net numeric, delivery numeric, total numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_permission('reports.view') or public.has_permission('finance.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  return query
  select g.d::date, count(o.id)::int, coalesce(sum(o.subtotal - o.discount), 0), coalesce(sum(o.delivery_fee), 0), coalesce(sum(o.total), 0)
    from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g(d)
    left join public.orders o on (o.created_at at time zone 'Africa/Cairo')::date = g.d::date
         and o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED')
   group by g.d order by g.d;
end $$;

create function public.report_products(p_from date, p_to date)
returns table (product_id uuid, name_en text, name_ar text, qty bigint, orders bigint, revenue numeric, cost numeric, lines_without_cost bigint, profit numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_fin boolean := public.has_permission('finance.view');
begin
  if not (public.has_permission('reports.view') or v_fin) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  return query
  select oi.product_id, max(oi.product_name_en), max(oi.product_name_ar), sum(oi.quantity)::bigint, count(distinct oi.order_id)::bigint,
         round(sum(oi.line_total * (1 - coalesce(o.discount / nullif(o.subtotal, 0), 0))), 2),
         case when v_fin then round(sum(oi.quantity * c.unit_cost), 2) end,
         case when v_fin then count(*) filter (where c.order_item_id is null) end,
         case when v_fin then round(sum(oi.line_total * (1 - coalesce(o.discount / nullif(o.subtotal, 0), 0)) - oi.quantity * coalesce(c.unit_cost, 0)), 2) end
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    left join public.order_item_costs c on c.order_item_id = oi.id
   where o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED')
     and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
   group by oi.product_id
   order by 6 desc;
end $$;

create function public.report_summary(p_from date, p_to date)
returns table (orders int, items_net numeric, delivery numeric, total_sales numeric, cogs numeric, lines_without_cost bigint, expenses numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_fin boolean := public.has_permission('finance.view');
begin
  if not (public.has_permission('reports.view') or v_fin) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  return query
  select (select count(*)::int from public.orders o where o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED') and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
         (select coalesce(sum(o.subtotal - o.discount), 0) from public.orders o where o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED') and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
         (select coalesce(sum(o.delivery_fee), 0) from public.orders o where o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED') and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
         (select coalesce(sum(o.total), 0) from public.orders o where o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED') and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
         case when v_fin then (select coalesce(round(sum(oi.quantity * c.unit_cost), 2), 0) from public.order_items oi join public.orders o on o.id = oi.order_id
              join public.order_item_costs c on c.order_item_id = oi.id
              where o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED') and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to) end,
         case when v_fin then (select count(*) from public.order_items oi join public.orders o on o.id = oi.order_id
              left join public.order_item_costs c on c.order_item_id = oi.id
              where c.order_item_id is null and o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED') and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to) end,
         case when v_fin then (select coalesce(sum(e.amount), 0) from public.expenses e where e.spent_on between p_from and p_to) end;
end $$;
revoke all on function public.report_sales_daily(date, date), public.report_products(date, date), public.report_summary(date, date) from public, anon;
grant execute on function public.report_sales_daily(date, date), public.report_products(date, date), public.report_summary(date, date) to authenticated;
