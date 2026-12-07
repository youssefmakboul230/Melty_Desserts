-- Milestone 7: loyalty points and business reports.
-- Rules live in business_settings 'loyalty' (edited in Admin > Loyalty). The ledger (loyalty_transactions) is insert-only and
-- unique per (order, type), so points can never be issued or reversed twice.

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal: the only writer of the loyalty ledger. Never lets a balance go below zero (a reversal of points that were
-- already spent takes what is left).
-- ---------------------------------------------------------------------------------------------------------------------
create function public.loyalty_post(p_customer uuid, p_order uuid, p_type text, p_points int, p_note text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_bal int; v_pts int;
begin
  if p_customer is null or coalesce(p_points, 0) = 0 then return 0; end if;
  insert into public.loyalty_accounts (customer_id) values (p_customer) on conflict (customer_id) do nothing;
  select balance into v_bal from public.loyalty_accounts where customer_id = p_customer for update;
  if p_order is not null and exists (select 1 from public.loyalty_transactions where order_id = p_order and type = p_type) then return 0; end if;
  v_pts := greatest(p_points, -v_bal);
  if v_pts = 0 then return 0; end if;
  update public.loyalty_accounts set balance = v_bal + v_pts, updated_at = now() where customer_id = p_customer;
  insert into public.loyalty_transactions (customer_id, order_id, type, points, balance_after, note, created_by)
  values (p_customer, p_order, p_type, v_pts, v_bal + v_pts, p_note, (select id from public.profiles where id = auth.uid()));
  return v_pts;
end $$;
revoke all on function public.loyalty_post(uuid, uuid, text, int, text) from public, anon, authenticated, service_role;

-- What this customer may redeem on an order whose goods (after discounts) are worth p_base. Redemption is in whole units.
create function public.loyalty_quote(p_customer uuid, p_base numeric) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c jsonb; v_bal int; v_unit int; v_egp numeric; v_min int; v_pct numeric; v_units int := 0;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  select value into c from public.business_settings where key = 'loyalty';
  select coalesce((select balance from public.loyalty_accounts where customer_id = p_customer), 0) into v_bal;
  v_unit := coalesce((c ->> 'points_per_redemption_unit')::int, 0);
  v_egp := coalesce((c ->> 'egp_per_redemption_unit')::numeric, 0);
  v_min := coalesce((c ->> 'min_redeem_points')::int, 0);
  v_pct := least(greatest(coalesce((c ->> 'max_redeem_percent_of_order')::numeric, 0), 0), 100);
  if coalesce((c ->> 'enabled')::boolean, false) and v_unit > 0 and v_egp > 0 and v_bal >= v_min then
    v_units := greatest(0, least(floor(v_bal::numeric / v_unit), floor(coalesce(p_base, 0) * v_pct / 100 / v_egp)))::int;
    if v_units * v_unit < v_min then v_units := 0; end if;
  end if;
  return jsonb_build_object('balance', v_bal, 'points', v_units * greatest(v_unit, 0), 'discount', round(v_units * v_egp, 2));
end $$;
revoke all on function public.loyalty_quote(uuid, numeric) from public, anon, authenticated;
grant execute on function public.loyalty_quote(uuid, numeric) to service_role;

-- Manual correction by staff, with a reason. Written to the ledger (and therefore to the audit log).
create function public.loyalty_adjust(p_customer uuid, p_points int, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_bal int;
begin
  if not public.has_permission('loyalty.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_points is null or p_points = 0 or abs(p_points) > 1000000 then raise exception 'INVALID_POINTS' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 200 then raise exception 'REASON_REQUIRED' using errcode = '22023'; end if;
  if not exists (select 1 from public.customers where id = p_customer) then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
  insert into public.loyalty_accounts (customer_id) values (p_customer) on conflict (customer_id) do nothing;
  select balance into v_bal from public.loyalty_accounts where customer_id = p_customer for update;
  if v_bal + p_points < 0 then raise exception 'INSUFFICIENT_POINTS' using errcode = 'P0001'; end if;
  perform public.loyalty_post(p_customer, null, 'ADJUST', p_points, btrim(p_reason));
  return v_bal + p_points;
end $$;
revoke all on function public.loyalty_adjust(uuid, int, text) from public, anon;
grant execute on function public.loyalty_adjust(uuid, int, text) to authenticated;

-- Earn on delivery; give redeemed points back on cancellation; take earned points back on refund.
create function public.loyalty_on_order() returns trigger language plpgsql security definer set search_path = '' as $$
declare c jsonb; v_earned int;
begin
  if new.status = 'DELIVERED' and old.status <> 'DELIVERED' and new.payment_status <> 'REFUNDED' then
    select value into c from public.business_settings where key = 'loyalty';
    if coalesce((c ->> 'enabled')::boolean, false) then
      perform public.loyalty_post(new.customer_id, new.id, 'EARN',
        floor(greatest(new.subtotal - new.discount - new.loyalty_discount, 0) * greatest(coalesce((c ->> 'earn_points_per_egp')::numeric, 0), 0))::int, new.order_number);
    end if;
  end if;
  if (new.status = 'CANCELLED' and old.status <> 'CANCELLED') or (new.payment_status = 'REFUNDED' and old.payment_status <> 'REFUNDED') then
    perform public.loyalty_post(new.customer_id, new.id, 'REVERSE_REDEEM', new.loyalty_points_redeemed, new.order_number);
    select points into v_earned from public.loyalty_transactions where order_id = new.id and type = 'EARN';
    perform public.loyalty_post(new.customer_id, new.id, 'REVERSE_EARN', -coalesce(v_earned, 0), new.order_number);
  end if;
  return null;
end $$;
revoke all on function public.loyalty_on_order() from public, anon, authenticated;
create trigger orders_loyalty after update of status, payment_status on public.orders for each row execute function public.loyalty_on_order();

-- ---------------------------------------------------------------------------------------------------------------------
-- place_order: as before, plus optional redemption. p.loyalty_customer is set by the server only after it has verified
-- that the browser owns an earlier order of that customer; it must also be the customer matched by the phone number.
-- ---------------------------------------------------------------------------------------------------------------------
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

  -- The admin's open/closed switch is enforced here, not only shown as a banner.
  if not coalesce((select (value ->> 'open')::boolean from public.business_settings where key = 'store_availability'), true) then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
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
  values (v_customer, 'WEBSITE', case when v_method = 'COD' then 'CONFIRMED' else 'AWAITING_PAYMENT' end::public.order_status, v_method,
    v_name, v_phone, v_wa, nullif(v_quote #>> '{zone,id}', '')::uuid,
    case when v_locale = 'ar' then v_quote #>> '{zone,name_ar}' else v_quote #>> '{zone,name_en}' end,
    v_addr, v_details, v_notes, (v_quote ->> 'subtotal')::numeric, (v_quote ->> 'delivery_fee')::numeric,
    (v_quote ->> 'discount')::numeric, v_redeem, v_ldisc, (v_quote ->> 'total')::numeric - v_ldisc, v_key, v_locale, v_quote ->> 'code', v_lat, v_lng, nullif(v_quote #>> '{zone,distance_km}', '')::numeric)
  returning * into v_order;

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

-- ---------------------------------------------------------------------------------------------------------------------
-- Reports. A "sale" is an order that is confirmed or further, and not refunded. Money from loyalty points is not revenue.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.is_sale(o public.orders) returns boolean language sql immutable set search_path = '' as $$
  select o.status in ('CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED') and o.payment_status <> 'REFUNDED'
$$;
revoke all on function public.is_sale(public.orders) from public, anon, authenticated;

create or replace function public.report_sales_daily(p_from date, p_to date)
returns table (day date, orders int, items_net numeric, delivery numeric, total numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_permission('reports.view') or public.has_permission('finance.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  return query
  select g.d::date, count(o.id)::int, coalesce(sum(o.subtotal - o.discount - o.loyalty_discount), 0), coalesce(sum(o.delivery_fee), 0), coalesce(sum(o.total), 0)
    from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g(d)
    left join public.orders o on (o.created_at at time zone 'Africa/Cairo')::date = g.d::date and public.is_sale(o)
   group by g.d order by g.d;
end $$;

create or replace function public.report_products(p_from date, p_to date)
returns table (product_id uuid, name_en text, name_ar text, qty bigint, orders bigint, revenue numeric, cost numeric, lines_without_cost bigint, profit numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_fin boolean := public.has_permission('finance.view');
begin
  if not (public.has_permission('reports.view') or v_fin) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  return query
  select oi.product_id, max(oi.product_name_en), max(oi.product_name_ar), sum(oi.quantity)::bigint, count(distinct oi.order_id)::bigint,
         round(sum(oi.line_total * (1 - coalesce((o.discount + o.loyalty_discount) / nullif(o.subtotal, 0), 0))), 2),
         case when v_fin then round(sum(oi.quantity * c.unit_cost), 2) end,
         case when v_fin then count(*) filter (where c.order_item_id is null) end,
         case when v_fin then round(sum(oi.line_total * (1 - coalesce((o.discount + o.loyalty_discount) / nullif(o.subtotal, 0), 0)) - oi.quantity * coalesce(c.unit_cost, 0)), 2) end
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    left join public.order_item_costs c on c.order_item_id = oi.id
   where public.is_sale(o) and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
   group by oi.product_id
   order by 6 desc;
end $$;

create or replace function public.report_summary(p_from date, p_to date)
returns table (orders int, items_net numeric, delivery numeric, total_sales numeric, cogs numeric, lines_without_cost bigint, expenses numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_fin boolean := public.has_permission('finance.view');
begin
  if not (public.has_permission('reports.view') or v_fin) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  return query
  with s as (select o.* from public.orders o where public.is_sale(o) and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
       l as (select oi.quantity, c.order_item_id, c.unit_cost from public.order_items oi join s on s.id = oi.order_id left join public.order_item_costs c on c.order_item_id = oi.id)
  select (select count(*)::int from s),
         (select coalesce(sum(s.subtotal - s.discount - s.loyalty_discount), 0) from s),
         (select coalesce(sum(s.delivery_fee), 0) from s),
         (select coalesce(sum(s.total), 0) from s),
         case when v_fin then (select coalesce(round(sum(l.quantity * l.unit_cost), 2), 0) from l where l.order_item_id is not null) end,
         case when v_fin then (select count(*) from l where l.order_item_id is null) end,
         case when v_fin then (select coalesce(sum(e.amount), 0) from public.expenses e where e.spent_on between p_from and p_to) end;
end $$;

-- Everything else the business reports page shows, in one round trip.
create function public.report_breakdown(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not (public.has_permission('reports.view') or public.has_permission('finance.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  with a as (select o.* from public.orders o where (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
       s as (select o.* from public.orders o where public.is_sale(o) and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
       buyers as (
         select s.customer_id, count(*) as in_range,
                exists (select 1 from public.orders p where p.customer_id = s.customer_id and public.is_sale(p)
                          and (p.created_at at time zone 'Africa/Cairo')::date < p_from) as had_before
           from s group by s.customer_id)
  select jsonb_build_object(
    'payments', coalesce((select jsonb_agg(x order by x.total desc) from (select payment_method as method, count(*) as orders, sum(total) as total from s group by 1) x), '[]'),
    'statuses', coalesce((select jsonb_agg(x order by x.orders desc) from (select status, count(*) as orders, sum(total) as total from a group by 1) x), '[]'),
    'cancellations', coalesce((select jsonb_agg(x order by x.orders desc) from (
        select a.cancellation_reason_code as code, max(c.label_en) as label_en, max(c.label_ar) as label_ar, count(*) as orders, sum(a.total) as total
          from a left join public.cancellation_reasons c on c.code = a.cancellation_reason_code where a.status = 'CANCELLED' group by 1) x), '[]'),
    'refunded', (select jsonb_build_object('orders', count(*), 'total', coalesce(sum(total), 0)) from a where payment_status = 'REFUNDED'),
    'delivery', coalesce((select jsonb_agg(x order by x.orders desc) from (
        select delivery_zone_name as zone, count(*) as orders, sum(delivery_fee) as fees, sum(total) as total, count(*) filter (where delivery_fee = 0) as free from s group by 1) x), '[]'),
    'monthly', coalesce((select jsonb_agg(x order by x.month) from (
        select to_char(created_at at time zone 'Africa/Cairo', 'YYYY-MM') as month, count(*) as orders, sum(total) as total from s group by 1) x), '[]'),
    'customers', (select jsonb_build_object('buyers', count(*), 'new', count(*) filter (where not had_before),
        'returning', count(*) filter (where had_before), 'repeat', count(*) filter (where in_range > 1)) from buyers),
    'codes', coalesce((select jsonb_agg(x order by x.orders desc) from (select discount_code as code, count(*) as orders, sum(discount) as discount from s where discount_code is not null group by 1) x), '[]'),
    'loyalty', (select jsonb_build_object(
        'earned', coalesce(sum(points) filter (where type in ('EARN', 'REVERSE_EARN')), 0),
        'redeemed', coalesce(-sum(points) filter (where type in ('REDEEM', 'REVERSE_REDEEM')), 0),
        'adjusted', coalesce(sum(points) filter (where type = 'ADJUST'), 0))
        from public.loyalty_transactions where (created_at at time zone 'Africa/Cairo')::date between p_from and p_to)
      || jsonb_build_object('discount', (select coalesce(sum(loyalty_discount), 0) from s),
                            'outstanding', (select coalesce(sum(balance), 0) from public.loyalty_accounts))
  ) into r;
  return r;
end $$;
revoke all on function public.report_breakdown(date, date) from public, anon;
grant execute on function public.report_breakdown(date, date) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Staff page safety: only a super admin can deactivate (or reactivate) a super admin.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.guard_profile_update() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id then raise exception 'profile id is immutable'; end if;
  if new.is_active is distinct from old.is_active then
    if not (public.is_trusted_context() or public.has_permission('staff.manage')) then
      raise exception 'not allowed to change account status' using errcode = '42501';
    end if;
    if not (public.is_trusted_context() or public.is_super_admin())
       and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = old.id and r.key = 'super_admin') then
      raise exception 'only a super admin can change a super admin account' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
