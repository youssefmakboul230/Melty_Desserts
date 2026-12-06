-- Delivery pricing by distance, plus the customer's map location on the order.
-- Settings key 'delivery_pricing' (staff-only, not public): mode ZONE (default, fixed fee per area) or DISTANCE
-- (base fee + per-km fee x straight-line km from the shop to the customer's pin). Free delivery stays OFF unless free_from is set.

alter table public.orders
  add column delivery_lat numeric(9,6) check (delivery_lat is null or delivery_lat between -90 and 90),
  add column delivery_lng numeric(9,6) check (delivery_lng is null or delivery_lng between -180 and 180),
  add column delivery_distance_km numeric(7,2) check (delivery_distance_km is null or delivery_distance_km >= 0);

insert into public.business_settings (key, value, is_public, is_sensitive, description)
values ('delivery_pricing', '{"mode":"ZONE","shop_lat":null,"shop_lng":null,"base_fee":0,"per_km":0,"min_fee":0,"max_km":null,"free_from":null}', false, false,
        'Delivery pricing: ZONE (fixed per area) or DISTANCE (base + per-km from the shop)')
on conflict (key) do nothing;

drop function public.compute_quote(jsonb, uuid, text);
create function public.compute_quote(p_items jsonb, p_zone uuid, p_code text default null, p_lat numeric default null, p_lng numeric default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r record; z record; dc record;
  v_lines jsonb := '[]'::jsonb;
  v_issues jsonb := '[]'::jsonb;
  v_sub numeric(10,2) := 0;
  v_fee numeric(10,2) := 0;
  v_disc numeric(10,2) := 0;
  v_unit numeric(10,2);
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
    v_unit := case when z.sale_price is not null and z.sale_price < z.price then z.sale_price else z.price end;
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

create or replace function public.place_order(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_method public.payment_method;
  v_locale text := coalesce(p ->> 'locale', 'ar');
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_phone text := btrim(coalesce(p ->> 'phone', ''));
  v_wa text := nullif(btrim(coalesce(p ->> 'whatsapp', '')), '');
  v_addr text := btrim(coalesce(p ->> 'address_line', ''));
  v_details text := nullif(btrim(coalesce(p ->> 'address_details', '')), '');
  v_notes text := nullif(btrim(coalesce(p ->> 'notes', '')), '');
  v_key text := nullif(btrim(coalesce(p ->> 'idempotency_key', '')), '');
  v_zone uuid := nullif(p ->> 'zone_id', '')::uuid;
  v_lat numeric := nullif(p ->> 'lat', '')::numeric;
  v_lng numeric := nullif(p ->> 'lng', '')::numeric;
  v_quote jsonb;
  v_existing public.orders;
  v_customer uuid;
  v_order public.orders;
  v_dc public.discount_codes;
  v_line jsonb;
  v_ids uuid[];
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;

  -- Replay of the same submission (double click / retry): return the original order, create nothing.
  if v_key is not null then
    select * into v_existing from public.orders where idempotency_key = v_key;
    if found then
      return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number, 'status', v_existing.status,
        'total', v_existing.total, 'payment_method', v_existing.payment_method, 'replayed', true);
    end if;
  end if;

  if coalesce(p ->> 'payment_method', '') not in ('COD', 'INSTAPAY') then raise exception 'INVALID_PAYMENT_METHOD' using errcode = 'P0001'; end if;
  v_method := (p ->> 'payment_method')::public.payment_method;
  if v_locale not in ('en', 'ar') then v_locale := 'ar'; end if;
  if length(v_name) not between 1 and 160 or length(v_phone) not between 6 and 20 or length(v_addr) not between 5 and 300
     or length(coalesce(v_details, '')) > 300 or length(coalesce(v_notes, '')) > 500 or length(coalesce(v_wa, '')) > 20 then
    raise exception 'INVALID_DETAILS' using errcode = 'P0001';
  end if;

  -- Basic abuse guard: at most 5 orders per phone number per hour.
  if (select count(*) from public.orders where phone = v_phone and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'RATE_LIMIT' using errcode = 'P0001';
  end if;

  -- Lock the stock rows in a fixed order (no deadlocks), then price from the committed state.
  select array_agg(distinct (e ->> 'variant_id')::uuid) into v_ids from jsonb_array_elements(p -> 'items') e;
  perform 1 from public.inventory where variant_id = any (v_ids) order by variant_id for update;
  if nullif(p ->> 'code', '') is not null then
    select * into v_dc from public.discount_codes where code = upper(btrim(p ->> 'code')) for update;
  end if;

  v_quote := public.compute_quote(p -> 'items', v_zone, p ->> 'code', v_lat, v_lng);
  if jsonb_array_length(v_quote -> 'issues') > 0 then
    raise exception 'ORDER_ISSUES' using errcode = 'P0001', detail = (v_quote -> 'issues')::text;
  end if;

  select id into v_customer from public.customers where phone = v_phone order by created_at limit 1;
  if v_customer is null then
    insert into public.customers (full_name, phone, whatsapp_number) values (v_name, v_phone, v_wa) returning id into v_customer;
  elsif v_wa is not null then
    update public.customers set whatsapp_number = v_wa where id = v_customer and whatsapp_number is null;
  end if;

  insert into public.orders (customer_id, source, status, payment_method, customer_name, phone, whatsapp_number, delivery_zone_id,
    delivery_zone_name, address_line, address_details, customer_notes, subtotal, delivery_fee, discount, total,
    idempotency_key, customer_locale, discount_code, delivery_lat, delivery_lng, delivery_distance_km)
  values (v_customer, 'WEBSITE', case when v_method = 'COD' then 'CONFIRMED' else 'AWAITING_PAYMENT' end::public.order_status, v_method,
    v_name, v_phone, v_wa, nullif(v_quote #>> '{zone,id}', '')::uuid,
    case when v_locale = 'ar' then v_quote #>> '{zone,name_ar}' else v_quote #>> '{zone,name_en}' end,
    v_addr, v_details, v_notes, (v_quote ->> 'subtotal')::numeric, (v_quote ->> 'delivery_fee')::numeric,
    (v_quote ->> 'discount')::numeric, (v_quote ->> 'total')::numeric, v_key, v_locale, v_quote ->> 'code', v_lat, v_lng, nullif(v_quote #>> '{zone,distance_km}', '')::numeric)
  returning * into v_order;

  for v_line in select * from jsonb_array_elements(v_quote -> 'lines') loop
    insert into public.order_items (order_id, variant_id, product_id, product_name_en, product_name_ar, variant_label, sku, unit_price, quantity, line_total)
    values (v_order.id, (v_line ->> 'variant_id')::uuid, (v_line ->> 'product_id')::uuid, v_line ->> 'name_en', v_line ->> 'name_ar',
      case when v_locale = 'ar' then coalesce(v_line ->> 'label_ar', v_line ->> 'label_en') else coalesce(v_line ->> 'label_en', v_line ->> 'label_ar') end,
      v_line ->> 'sku', (v_line ->> 'unit_price')::numeric, (v_line ->> 'qty')::int, (v_line ->> 'line_total')::numeric);
    perform public.adjust_stock((v_line ->> 'variant_id')::uuid, -((v_line ->> 'qty')::int), 'SALE', null, v_order.id);
  end loop;

  if v_quote ->> 'code' is not null then
    update public.discount_codes set uses = uses + 1 where code = v_quote ->> 'code';
  end if;

  return jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'status', v_order.status,
    'total', v_order.total, 'payment_method', v_order.payment_method, 'replayed', false);
end $$;

revoke all on function public.compute_quote(jsonb, uuid, text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.compute_quote(jsonb, uuid, text, numeric, numeric) to service_role;
