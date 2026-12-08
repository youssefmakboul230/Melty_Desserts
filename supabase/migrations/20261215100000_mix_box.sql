-- Packs and mix boxes. "pieces" = how many pieces a product is sold as. A product with mix_shape_ids is a box the
-- customer fills: that many pieces, chosen from the products of those shapes. The choice is written into the order line.

alter table public.products
  add column pieces int check (pieces between 1 and 100),
  add column mix_shape_ids uuid[] not null default '{}';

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
  v_choices_en text; v_choices_ar text; v_total_qty int;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'TOO_MANY_LINES' using errcode = 'P0001'; end if;

  for r in
    -- a mix box is told apart by the pieces chosen for it, so two different boxes of one size stay two lines
    select (e ->> 'variant_id')::uuid as vid,
           (select jsonb_agg(x order by x) from jsonb_array_elements_text(case when jsonb_typeof(e -> 'picks') = 'array' then e -> 'picks' else '[]'::jsonb end) x) as picks,
           sum((e ->> 'qty')::int)::int as qty
    from jsonb_array_elements(p_items) e group by 1, 2 order by 1, 2
  loop
    if r.qty < 1 or r.qty > 99 then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'QTY_LIMIT'));
      continue;
    end if;
    select v.id, v.product_id, v.sku, v.label_en, v.label_ar, v.price, v.sale_price, i.quantity, p.pieces, p.mix_shape_ids,
           (select name from public.product_translations t where t.product_id = p.id and t.locale = 'en') as name_en,
           (select name from public.product_translations t where t.product_id = p.id and t.locale = 'ar') as name_ar
      into z
      from public.product_variants v
      join public.products p on p.id = v.product_id and p.status = 'ACTIVE'
      join public.inventory i on i.variant_id = v.id
     where v.id = r.vid and v.is_active and v.price > 0;      -- price 0 = "not priced yet": it cannot be sold
    if not found then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'UNAVAILABLE'));
      continue;
    end if;
    v_choices_en := null; v_choices_ar := null;
    if cardinality(z.mix_shape_ids) > 0 then
      -- exactly the number of pieces in the box, each one a product on sale in an allowed shape
      if z.pieces is null or r.picks is null or jsonb_array_length(r.picks) <> z.pieces or exists (
           select 1 from jsonb_array_elements_text(r.picks) x where not exists (
             select 1 from public.products c where c.id = x::uuid and c.status = 'ACTIVE' and c.shape_id = any (z.mix_shape_ids) and cardinality(c.mix_shape_ids) = 0)) then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'BOX_INCOMPLETE'));
        continue;
      end if;
      select string_agg(coalesce(t.en, t.ar) || ' ×' || t.n, ', ' order by t.en), string_agg(coalesce(t.ar, t.en) || ' ×' || t.n, '، ' order by t.en)
        into v_choices_en, v_choices_ar
        from (select count(*) as n,
                (select name from public.product_translations where product_id = x::uuid and locale = 'en') as en,
                (select name from public.product_translations where product_id = x::uuid and locale = 'ar') as ar
              from jsonb_array_elements_text(r.picks) x group by x) t;
    end if;
    -- the customer pays the best of: list price, the size's own sale price, or the best active offer (offers do not stack)
    v_pct := public.offer_percent(z.product_id);
    v_unit := least(case when z.sale_price is not null and z.sale_price < z.price then z.sale_price else z.price end,
                    case when v_pct > 0 then round(z.price * (100 - v_pct) / 100, 2) else z.price end);
    -- several boxes of the same size draw on one stock figure
    select sum((e ->> 'qty')::int)::int into v_total_qty from jsonb_array_elements(p_items) e where (e ->> 'variant_id')::uuid = r.vid;
    if z.quantity < v_total_qty then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'INSUFFICIENT_STOCK', 'available', z.quantity));
    end if;
    v_sub := v_sub + v_unit * r.qty;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', z.id, 'product_id', z.product_id, 'sku', z.sku,
      'name_en', coalesce(z.name_en, z.name_ar, z.sku), 'name_ar', coalesce(z.name_ar, z.name_en, z.sku),
      'label_en', z.label_en, 'label_ar', z.label_ar, 'choices_en', v_choices_en, 'choices_ar', v_choices_ar, 'picks', r.picks, 'unit_price', v_unit, 'qty', r.qty, 'line_total', v_unit * r.qty));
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
  v_redeem int := coalesce(nullif(p ->> 'redeem_points', '')::int, 0);
  v_loyal uuid := nullif(p ->> 'loyalty_customer', '')::uuid;
  v_ldisc numeric := 0;
  v_lq jsonb;
  v_quote jsonb;
  v_existing public.orders;
  v_customer uuid;
  v_order public.orders;
  v_dc public.discount_codes;
  v_line jsonb;
  v_ids uuid[];
  v_staff uuid := nullif(p ->> 'staff_id', '')::uuid;      -- set by the server for an order entered by staff
  v_source public.order_source := 'WEBSITE';
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;

  -- A staff order must name an active person who may create orders; the server checked it already, this checks again.
  if v_staff is not null then
    if not exists (select 1 from public.profiles pr join public.user_roles ur on ur.user_id = pr.id join public.roles r on r.id = ur.role_id
                    where pr.id = v_staff and pr.is_active and (r.key = 'super_admin' or exists (
                      select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'orders.create'))) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    v_source := case when p ->> 'source' = 'WHATSAPP' then 'WHATSAPP' else 'ADMIN' end::public.order_source;
  end if;

  -- Replay of the same submission (double click / retry): return the original order, create nothing.
  if v_key is not null then
    select * into v_existing from public.orders where idempotency_key = v_key;
    if found then
      return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number, 'status', v_existing.status,
        'total', v_existing.total, 'payment_method', v_existing.payment_method, 'replayed', true);
    end if;
  end if;

  -- The admin's open/closed switch is enforced here, not only shown as a banner. Staff can still record phone orders.
  if v_staff is null and not coalesce((select (value ->> 'open')::boolean from public.business_settings where key = 'store_availability'), true) then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;

  if coalesce(p ->> 'payment_method', '') not in ('COD', 'INSTAPAY') then raise exception 'INVALID_PAYMENT_METHOD' using errcode = 'P0001'; end if;
  v_method := (p ->> 'payment_method')::public.payment_method;
  if v_locale not in ('en', 'ar') then v_locale := 'ar'; end if;
  if length(v_name) not between 1 and 160 or length(v_phone) not between 6 and 20 or length(v_addr) not between 5 and 300
     or length(coalesce(v_details, '')) > 300 or length(coalesce(v_notes, '')) > 500 or length(coalesce(v_wa, '')) > 20 then
    raise exception 'INVALID_DETAILS' using errcode = 'P0001';
  end if;

  -- Basic abuse guard: at most 5 website orders per phone number per hour.
  if v_staff is null and (select count(*) from public.orders where phone = v_phone and created_at > now() - interval '1 hour') >= 5 then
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

  if v_redeem > 0 then
    if v_loyal is null or v_loyal <> v_customer then raise exception 'LOYALTY_CHANGED' using errcode = 'P0001'; end if;
    perform 1 from public.loyalty_accounts where customer_id = v_customer for update;     -- two checkouts cannot spend the same points
    v_lq := public.loyalty_quote(v_customer, (v_quote ->> 'subtotal')::numeric - (v_quote ->> 'discount')::numeric);
    -- The customer is charged exactly what the screen showed, or nothing happens and they see the new figure.
    if (v_lq ->> 'points')::int <> v_redeem then raise exception 'LOYALTY_CHANGED' using errcode = 'P0001'; end if;
    v_ldisc := (v_lq ->> 'discount')::numeric;
  else
    v_redeem := 0;
  end if;

  insert into public.orders (customer_id, source, status, payment_method, customer_name, phone, whatsapp_number, delivery_zone_id,
    delivery_zone_name, address_line, address_details, customer_notes, subtotal, delivery_fee, discount, loyalty_points_redeemed, loyalty_discount, total,
    idempotency_key, customer_locale, discount_code, delivery_lat, delivery_lng, delivery_distance_km)
  values (v_customer, v_source, case when v_method = 'COD' then 'CONFIRMED' else 'AWAITING_PAYMENT' end::public.order_status, v_method,
    v_name, v_phone, v_wa, nullif(v_quote #>> '{zone,id}', '')::uuid,
    case when v_locale = 'ar' then v_quote #>> '{zone,name_ar}' else v_quote #>> '{zone,name_en}' end,
    v_addr, v_details, v_notes, (v_quote ->> 'subtotal')::numeric, (v_quote ->> 'delivery_fee')::numeric,
    (v_quote ->> 'discount')::numeric, v_redeem, v_ldisc, (v_quote ->> 'total')::numeric - v_ldisc, v_key, v_locale, v_quote ->> 'code', v_lat, v_lng, nullif(v_quote #>> '{zone,distance_km}', '')::numeric)
  returning * into v_order;

  if v_staff is not null then
    insert into public.order_notes (order_id, note, created_by) values (v_order.id, 'سُجّل يدويًا من لوحة التحكم / Entered by staff', v_staff);
  end if;

  perform public.loyalty_post(v_customer, v_order.id, 'REDEEM', -v_redeem, v_order.order_number);

  for v_line in select * from jsonb_array_elements(v_quote -> 'lines') loop
    insert into public.order_items (order_id, variant_id, product_id, product_name_en, product_name_ar, variant_label, sku, unit_price, quantity, line_total)
    values (v_order.id, (v_line ->> 'variant_id')::uuid, (v_line ->> 'product_id')::uuid, v_line ->> 'name_en', v_line ->> 'name_ar',
      nullif(concat_ws(' · ', case when v_locale = 'ar' then coalesce(v_line ->> 'label_ar', v_line ->> 'label_en') else coalesce(v_line ->> 'label_en', v_line ->> 'label_ar') end,
        case when v_locale = 'ar' then v_line ->> 'choices_ar' else v_line ->> 'choices_en' end), ''),   -- a mix box records what was chosen
      v_line ->> 'sku', (v_line ->> 'unit_price')::numeric, (v_line ->> 'qty')::int, (v_line ->> 'line_total')::numeric);
    perform public.adjust_stock((v_line ->> 'variant_id')::uuid, -((v_line ->> 'qty')::int), 'SALE', null, v_order.id);
  end loop;

  if v_quote ->> 'code' is not null then
    update public.discount_codes set uses = uses + 1 where code = v_quote ->> 'code';
  end if;

  return jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'status', v_order.status,
    'total', v_order.total, 'payment_method', v_order.payment_method, 'replayed', false);
end $$;
