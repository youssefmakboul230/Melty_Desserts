-- Shopify storefront (decided 2026-12-14): the shop runs on Shopify, the admin/ERP stays here.
-- Every Shopify order arrives through a signed webhook (/api/shopify/webhook) and is written into the SAME orders table,
-- so it shows in the admin order list at once, decrements ERP stock and counts in every report.
-- Lines are matched to ERP variants by SKU (the Shopify product CSV keeps the ERP SKUs unchanged).

alter type public.order_source add value if not exists 'SHOPIFY';

-- One row per Shopify order: makes the webhook idempotent (Shopify retries and may send the same order twice)
-- and keeps what could not be matched, for staff to look at.
create table public.shopify_orders (
  shopify_order_id bigint primary key,
  shop_domain text not null check (length(shop_domain) between 1 and 255),
  shopify_name text check (length(shopify_name) <= 40),                  -- e.g. "#1001", as the customer sees it
  order_id uuid not null unique references public.orders(id) on delete restrict,
  financial_status text check (length(financial_status) <= 40),
  gateway text check (length(gateway) <= 120),
  unmatched_lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger shopify_orders_updated before update on public.shopify_orders for each row execute function public.set_updated_at();
alter table public.shopify_orders enable row level security;
revoke all on public.shopify_orders from public, anon, authenticated;
grant select on public.shopify_orders to authenticated;
create policy shopify_orders_read on public.shopify_orders for select to authenticated using ((select public.has_permission('orders.view')));

/*
  Records one Shopify order. Called only by the server (service role) after the webhook signature was verified.
  p = { shopify_id, shop, name, financial_status, gateway, customer_name, phone, email, address_line, address_details,
        zone_name, notes, locale, shipping, discount, total,
        lines: [{ sku, title, variant_title, qty, unit_price }] }
  Returns { order_id, order_number, replayed, unmatched }.
*/
create or replace function public.import_shopify_order(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sid bigint := (p ->> 'shopify_id')::bigint;
  v_existing public.shopify_orders;
  v_number text;
  v_name text := left(coalesce(nullif(btrim(p ->> 'customer_name'), ''), 'Shopify customer'), 160);
  v_phone text := left(regexp_replace(coalesce(p ->> 'phone', ''), '[^0-9+]', '', 'g'), 20);
  v_email text := nullif(left(btrim(coalesce(p ->> 'email', '')), 200), '');
  v_locale text := case when p ->> 'locale' like 'ar%' then 'ar' else 'en' end;
  v_gateway text := left(coalesce(p ->> 'gateway', ''), 120);
  v_method public.payment_method;
  v_customer uuid;
  v_order public.orders;
  v_line jsonb;
  v_variant record;
  v_qty int;
  v_unit numeric(10,2);
  v_subtotal numeric(10,2) := 0;
  v_fee numeric(10,2) := greatest(coalesce((p ->> 'shipping')::numeric, 0), 0);
  v_discount numeric(10,2) := greatest(coalesce((p ->> 'discount')::numeric, 0), 0);
  v_shop_total numeric(10,2) := coalesce((p ->> 'total')::numeric, 0);
  v_matched jsonb := '[]'::jsonb;
  v_unmatched jsonb := '[]'::jsonb;
  v_stock_issues text[] := '{}';
  v_note text;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_sid is null then raise exception 'INVALID_SHOPIFY_ORDER' using errcode = 'P0001'; end if;

  -- The same order twice (Shopify retries, or orders/create and orders/paid both arrive): nothing new is created.
  perform pg_advisory_xact_lock(v_sid);
  select * into v_existing from public.shopify_orders where shopify_order_id = v_sid;
  if found then
    update public.shopify_orders set financial_status = coalesce(left(p ->> 'financial_status', 40), financial_status) where shopify_order_id = v_sid;
    select order_number into v_number from public.orders where id = v_existing.order_id;
    return jsonb_build_object('order_id', v_existing.order_id, 'order_number', v_number, 'replayed', true, 'unmatched', v_existing.unmatched_lines);
  end if;

  if length(v_phone) < 6 then v_phone := 'shp-' || right(v_sid::text, 15); end if;

  -- Match every line to an ERP variant by SKU. Unknown SKUs are kept aside and named in a staff note.
  for v_line in select * from jsonb_array_elements(coalesce(p -> 'lines', '[]'::jsonb)) loop
    v_qty := greatest(coalesce((v_line ->> 'qty')::int, 1), 1);
    v_unit := greatest(coalesce((v_line ->> 'unit_price')::numeric, 0), 0);
    select v.id, v.product_id, v.sku, v.label_en, v.label_ar,
           (select name from public.product_translations t where t.product_id = v.product_id and t.locale = 'en') name_en,
           (select name from public.product_translations t where t.product_id = v.product_id and t.locale = 'ar') name_ar
      into v_variant from public.product_variants v where v.sku = btrim(coalesce(v_line ->> 'sku', ''));
    if found then
      v_matched := v_matched || jsonb_build_object('variant_id', v_variant.id, 'product_id', v_variant.product_id, 'sku', v_variant.sku,
        'name_en', coalesce(v_variant.name_en, v_line ->> 'title', v_variant.sku), 'name_ar', v_variant.name_ar,
        'label', case when v_locale = 'ar' then coalesce(v_variant.label_ar, v_variant.label_en) else coalesce(v_variant.label_en, v_variant.label_ar) end,
        'qty', v_qty, 'unit', v_unit);
      v_subtotal := v_subtotal + v_unit * v_qty;
    else
      v_unmatched := v_unmatched || jsonb_build_object('sku', v_line ->> 'sku', 'title', left(coalesce(v_line ->> 'title', ''), 200),
        'variant', left(coalesce(v_line ->> 'variant_title', ''), 100), 'qty', v_qty, 'unit_price', v_unit);
    end if;
  end loop;
  v_discount := least(v_discount, v_subtotal + v_fee);

  select id into v_customer from public.customers where phone = v_phone order by created_at limit 1;
  if v_customer is null then
    insert into public.customers (full_name, phone, email) values (v_name, v_phone, v_email) returning id into v_customer;
  elsif v_email is not null then
    update public.customers set email = v_email where id = v_customer and email is null;
  end if;

  -- InstaPay (a manual payment method in Shopify) follows the usual InstaPay path; everything else is handled
  -- like cash on delivery, with the real Shopify gateway and payment state written in a staff note.
  v_method := case when v_gateway ilike '%insta%' then 'INSTAPAY' else 'COD' end::public.payment_method;

  insert into public.orders (customer_id, source, status, payment_method, customer_name, phone, whatsapp_number,
    delivery_zone_name, address_line, address_details, customer_notes, subtotal, delivery_fee, discount, total,
    idempotency_key, customer_locale)
  values (v_customer, 'SHOPIFY', case when v_method = 'COD' then 'CONFIRMED' else 'AWAITING_PAYMENT' end::public.order_status, v_method,
    v_name, v_phone, case when v_phone like 'shp-%' then null else v_phone end,
    left(coalesce(nullif(btrim(p ->> 'zone_name'), ''), 'Shopify'), 120),
    left(coalesce(nullif(btrim(p ->> 'address_line'), ''), '—'), 300), nullif(left(btrim(coalesce(p ->> 'address_details', '')), 300), ''),
    nullif(left(btrim(coalesce(p ->> 'notes', '')), 500), ''),
    v_subtotal, v_fee, v_discount, v_subtotal + v_fee - v_discount, 'shopify:' || v_sid::text, v_locale)
  returning * into v_order;

  for v_line in select * from jsonb_array_elements(v_matched) loop
    insert into public.order_items (order_id, variant_id, product_id, product_name_en, product_name_ar, variant_label, sku, unit_price, quantity, line_total)
    values (v_order.id, (v_line ->> 'variant_id')::uuid, (v_line ->> 'product_id')::uuid, v_line ->> 'name_en', v_line ->> 'name_ar',
      v_line ->> 'label', v_line ->> 'sku', (v_line ->> 'unit')::numeric, (v_line ->> 'qty')::int, (v_line ->> 'unit')::numeric * (v_line ->> 'qty')::int);
    -- The sale already happened on Shopify: a stock shortfall must not lose the order, it becomes a note instead.
    begin
      perform public.adjust_stock((v_line ->> 'variant_id')::uuid, -((v_line ->> 'qty')::int), 'SALE', null, v_order.id);
    exception when others then
      v_stock_issues := v_stock_issues || (v_line ->> 'sku');
    end;
  end loop;

  insert into public.shopify_orders (shopify_order_id, shop_domain, shopify_name, order_id, financial_status, gateway, unmatched_lines)
  values (v_sid, left(coalesce(nullif(p ->> 'shop', ''), 'unknown'), 255), left(p ->> 'name', 40), v_order.id, left(p ->> 'financial_status', 40), nullif(v_gateway, ''), v_unmatched);

  v_note := 'طلب من متجر Shopify / Shopify order ' || coalesce(p ->> 'name', '#' || v_sid::text)
    || ' · ' || coalesce(nullif(v_gateway, ''), 'no gateway') || ' · ' || coalesce(p ->> 'financial_status', 'unknown');
  if jsonb_array_length(v_unmatched) > 0 then
    v_note := v_note || E'\nمنتجات غير معروفة (SKU) / Unmatched items: '
      || (select string_agg(coalesce(e ->> 'title', '?') || coalesce(' (' || nullif(e ->> 'variant', '') || ')', '') || ' x' || (e ->> 'qty') || ' [' || coalesce(e ->> 'sku', 'no SKU') || ']', '; ')
          from jsonb_array_elements(v_unmatched) e);
  end if;
  if cardinality(v_stock_issues) > 0 then
    v_note := v_note || E'\nالمخزون غير كافٍ / Stock was short for: ' || array_to_string(v_stock_issues, ', ');
  end if;
  if v_order.total <> v_shop_total then
    v_note := v_note || E'\nإجمالي Shopify / Shopify total: ' || v_shop_total::text || ' (here: ' || v_order.total::text || ')';
  end if;
  insert into public.order_notes (order_id, note) values (v_order.id, left(v_note, 2000));

  return jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'replayed', false, 'unmatched', v_unmatched);
end $$;
revoke all on function public.import_shopify_order(jsonb) from public, anon, authenticated;
grant execute on function public.import_shopify_order(jsonb) to service_role;
