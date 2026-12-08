-- Manual order entry (specification section 7): staff record phone or chat orders through the SAME function as the
-- website, so prices, offers, codes and stock behave identically. Only the server (service role) can call it.
-- Additive: without p.staff_id it behaves exactly as before.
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
