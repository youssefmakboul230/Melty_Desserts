-- Milestone 4: checkout, order placement, payment-proof and verification workflows, notifications, discount codes.
-- Every money/stock/status decision is made INSIDE the database in one transaction. The website only sends ids and quantities.

alter table public.orders add column customer_locale text not null default 'ar' check (customer_locale in ('en', 'ar'));
alter table public.orders add column discount_code text;

-- ---------------------------------------------------------------------------------------------------------------------
-- Discount codes (checked at checkout; usage counted atomically with the order)
-- ---------------------------------------------------------------------------------------------------------------------
create table public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  kind text not null check (kind in ('PERCENT', 'FIXED')),
  value numeric(10,2) not null check (value > 0),
  max_discount numeric(10,2) check (max_discount is null or max_discount > 0),
  min_subtotal numeric(10,2) not null default 0 check (min_subtotal >= 0),
  max_uses int check (max_uses is null or max_uses > 0),
  uses int not null default 0 check (uses >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'PERCENT' or value <= 100),
  check (starts_at is null or ends_at is null or ends_at > starts_at)
);
create trigger discount_codes_updated before update on public.discount_codes for each row execute function public.set_updated_at();
create trigger audit_discount_codes after insert or update or delete on public.discount_codes for each row execute function public.audit_row_change();
alter table public.discount_codes enable row level security;
grant select, insert, delete on public.discount_codes to authenticated;
grant update (code, kind, value, max_discount, min_subtotal, max_uses, starts_at, ends_at, is_active) on public.discount_codes to authenticated;
create policy discount_codes_read on public.discount_codes for select to authenticated using ((select public.has_permission('settings.view')));
create policy discount_codes_insert on public.discount_codes for insert to authenticated with check ((select public.has_permission('settings.manage')) and uses = 0);
create policy discount_codes_update on public.discount_codes for update to authenticated
  using ((select public.has_permission('settings.manage'))) with check ((select public.has_permission('settings.manage')));
create policy discount_codes_delete on public.discount_codes for delete to authenticated using ((select public.has_permission('settings.manage')) and uses = 0);

-- ---------------------------------------------------------------------------------------------------------------------
-- compute_quote: the single source of truth for prices, delivery fee and discount.
-- Never trusts any price from the browser. Returns the lines, totals and a list of problems (issues) instead of failing.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.compute_quote(p_items jsonb, p_zone uuid, p_code text default null)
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

  if p_zone is null then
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
-- place_order: validates, prices, reserves stock and creates the order in ONE transaction.
-- COD => CONFIRMED immediately. InstaPay => AWAITING_PAYMENT. Called only by trusted server code (service role).
-- ---------------------------------------------------------------------------------------------------------------------
create function public.place_order(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
  if v_zone is not null and nullif(p ->> 'code', '') is not null then
    select * into v_dc from public.discount_codes where code = upper(btrim(p ->> 'code')) for update;
  end if;

  v_quote := public.compute_quote(p -> 'items', v_zone, p ->> 'code');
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
    idempotency_key, customer_locale, discount_code)
  values (v_customer, 'WEBSITE', case when v_method = 'COD' then 'CONFIRMED' else 'AWAITING_PAYMENT' end::public.order_status, v_method,
    v_name, v_phone, v_wa, v_zone,
    case when v_locale = 'ar' then v_quote #>> '{zone,name_ar}' else v_quote #>> '{zone,name_en}' end,
    v_addr, v_details, v_notes, (v_quote ->> 'subtotal')::numeric, (v_quote ->> 'delivery_fee')::numeric,
    (v_quote ->> 'discount')::numeric, (v_quote ->> 'total')::numeric, v_key, v_locale, v_quote ->> 'code')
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

-- ---------------------------------------------------------------------------------------------------------------------
-- record_payment_proof: a customer (website) or staff (WhatsApp hand-off) submitted a transfer screenshot.
-- Moves the order to AWAITING_PAYMENT_VERIFICATION. It can NEVER mark anything paid or confirmed.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.record_payment_proof(p_order uuid, p_source text, p_path text, p_mime text, p_size bigint, p_sha256 text, p_whatsapp_from text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_proof uuid;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_source not in ('WEBSITE', 'WHATSAPP', 'ADMIN') then raise exception 'invalid source'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001'; end if;
  if o.payment_method <> 'INSTAPAY' or o.status <> 'AWAITING_PAYMENT' then
    raise exception 'PROOF_NOT_ACCEPTED' using errcode = 'P0001';
  end if;
  update public.payment_proofs set status = 'SUPERSEDED' where order_id = p_order and status = 'SUBMITTED';
  insert into public.payment_proofs (order_id, source, storage_path, mime_type, size_bytes, sha256, whatsapp_from)
  values (p_order, p_source, p_path, p_mime, p_size, p_sha256, p_whatsapp_from) returning id into v_proof;
  update public.orders set payment_status = 'AWAITING_VERIFICATION', status = 'AWAITING_PAYMENT_VERIFICATION' where id = p_order;
  return v_proof;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- verify_payment: ONLY a signed-in person holding payments.verify can confirm / reject / ask for a new screenshot.
-- The decision log row and the order update happen in the same transaction (the order guard checks exactly that).
-- ---------------------------------------------------------------------------------------------------------------------
create function public.verify_payment(p_order uuid, p_action text, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_proof public.payment_proofs; v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.has_permission('payments.verify') then
    raise exception 'only an authorized payment verifier can do this' using errcode = '42501';
  end if;
  if p_action not in ('CONFIRMED', 'REJECTED', 'REQUESTED_NEW') then raise exception 'invalid action'; end if;
  if p_action <> 'CONFIRMED' and coalesce(btrim(p_notes), '') = '' then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001'; end if;
  if o.payment_method <> 'INSTAPAY' or o.status <> 'AWAITING_PAYMENT_VERIFICATION' then
    raise exception 'NOT_AWAITING_VERIFICATION' using errcode = 'P0001';
  end if;
  select * into v_proof from public.payment_proofs where order_id = p_order and status = 'SUBMITTED' order by submitted_at desc limit 1;

  if p_action = 'CONFIRMED' then
    insert into public.payment_verification_logs (order_id, proof_id, action, performed_by, notes) values (p_order, v_proof.id, 'CONFIRMED', v_uid, p_notes);
    if v_proof.id is not null then
      update public.payment_proofs set status = 'ACCEPTED', reviewed_by = v_uid, reviewed_at = now(), review_notes = p_notes where id = v_proof.id;
    end if;
    update public.orders set payment_status = 'PAID', status = 'CONFIRMED' where id = p_order;
    insert into public.payments (order_id, kind, amount, reference, note, recorded_by)
    values (p_order, 'PAYMENT_VERIFIED', o.total, v_proof.id::text, p_notes, v_uid);
  else
    insert into public.payment_verification_logs (order_id, proof_id, action, performed_by, notes) values (p_order, v_proof.id, 'REJECTED', v_uid, p_notes);
    if p_action = 'REQUESTED_NEW' then
      insert into public.payment_verification_logs (order_id, proof_id, action, performed_by, notes) values (p_order, v_proof.id, 'REQUESTED_NEW', v_uid, p_notes);
    end if;
    if v_proof.id is not null then
      update public.payment_proofs set status = 'REJECTED', reviewed_by = v_uid, reviewed_at = now(), rejection_reason = p_notes where id = v_proof.id;
    end if;
    update public.orders set payment_status = 'REJECTED', status = 'AWAITING_PAYMENT' where id = p_order;
  end if;
  return jsonb_build_object('order_id', p_order, 'action', p_action);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Stock goes back on the shelf automatically when an order is cancelled BEFORE preparation started.
-- (After preparation the goods may be unusable, so staff adjust stock manually and record why.)
-- ---------------------------------------------------------------------------------------------------------------------
create function public.orders_restock_on_cancel() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; cur int;
begin
  if new.status = 'CANCELLED' and old.status in ('AWAITING_PAYMENT', 'AWAITING_PAYMENT_VERIFICATION', 'CONFIRMED') then
    for r in select variant_id, sum(quantity)::int as q from public.order_items where order_id = new.id group by variant_id order by variant_id loop
      select quantity into cur from public.inventory where variant_id = r.variant_id for update;
      if found then
        update public.inventory set quantity = cur + r.q, updated_at = now() where variant_id = r.variant_id;
        insert into public.inventory_movements (variant_id, movement_type, previous_quantity, new_quantity, delta, reason, order_id, created_by)
        values (r.variant_id, 'CANCEL_RESTOCK', cur, cur + r.q, r.q, 'order ' || new.order_number || ' cancelled', new.id, auth.uid());
      end if;
    end loop;
  end if;
  return null;
end $$;
create trigger orders_restock after update on public.orders for each row when (new.status is distinct from old.status) execute function public.orders_restock_on_cancel();

-- ---------------------------------------------------------------------------------------------------------------------
-- Central notification queue: one trigger turns order events into notification rows (WhatsApp delivery is Milestone 6).
-- A notification problem can never block or corrupt an order: this only inserts queue rows.
-- Cancellation notices are queued by the admin action, because staff choose whether to notify.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.orders_enqueue_notifications() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if tg_op = 'INSERT' then
    k := case when new.payment_method = 'COD' then 'cod_confirmed' else 'order_created' end;
  elsif new.status is distinct from old.status then
    k := case new.status
      when 'AWAITING_PAYMENT_VERIFICATION' then 'instapay_proof_received'
      when 'CONFIRMED' then case when new.payment_method = 'INSTAPAY' then 'payment_verified' end
      when 'AWAITING_PAYMENT' then case when old.status = 'AWAITING_PAYMENT_VERIFICATION' then 'proof_rejected' end
      when 'PREPARING' then 'order_preparing'
      when 'READY_FOR_DELIVERY' then 'order_ready'
      when 'OUT_FOR_DELIVERY' then 'order_out_for_delivery'
      when 'DELIVERED' then 'order_delivered'
      else null end;
  end if;
  if k is not null then
    insert into public.notifications (order_id, customer_id, channel, template_key, locale, payload, dedupe_key)
    values (new.id, new.customer_id, 'WHATSAPP', k, new.customer_locale,
      jsonb_build_object('order_number', new.order_number, 'name', new.customer_name, 'total', new.total, 'payment_method', new.payment_method),
      new.id::text || ':' || k || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text)
    on conflict (dedupe_key) do nothing;
  end if;
  return null;
end $$;
create trigger orders_notify after insert or update on public.orders for each row execute function public.orders_enqueue_notifications();

insert into public.message_templates (key, locale, body) values
 ('cod_confirmed', 'en', 'Your Melty Desserts order {order_number} has been confirmed! We''re getting it ready for you. Thank you for choosing Melty Desserts.'),
 ('cod_confirmed', 'ar', 'تم تأكيد طلبك {order_number} من ميلتي ديزرتس! بنجهّزه لك دلوقتي. شكراً لاختيارك ميلتي ديزرتس.'),
 ('order_created', 'en', 'Hello {name}, we received your order {order_number} (total EGP {total}). Please complete the InstaPay transfer and send us the screenshot so we can confirm it.'),
 ('order_created', 'ar', 'أهلاً {name}، استلمنا طلبك {order_number} (الإجمالي {total} ج.م). من فضلك أكمل التحويل عبر إنستاباي وابعتلنا صورة التحويل عشان نأكد الطلب.'),
 ('instapay_proof_received', 'en', 'We received your payment proof for order {order_number}. We will confirm it as soon as we verify the transfer.'),
 ('instapay_proof_received', 'ar', 'استلمنا إثبات الدفع لطلبك {order_number}. هنأكد الطلب أول ما نتحقق من التحويل.'),
 ('payment_verified', 'en', 'Your payment for order {order_number} is verified and your order is confirmed. Thank you for choosing Melty Desserts!'),
 ('payment_verified', 'ar', 'تم التحقق من دفع طلبك {order_number} وتأكيد الطلب. شكراً لاختيارك ميلتي ديزرتس!'),
 ('proof_rejected', 'en', 'We could not verify the payment for order {order_number}. Please send a new, clear transfer screenshot.'),
 ('proof_rejected', 'ar', 'مقدرناش نتحقق من الدفع لطلبك {order_number}. من فضلك ابعت صورة تحويل جديدة وواضحة.'),
 ('order_preparing', 'en', 'Your order {order_number} is being prepared.'),
 ('order_preparing', 'ar', 'طلبك {order_number} قيد التحضير.'),
 ('order_ready', 'en', 'Your order {order_number} is ready.'),
 ('order_ready', 'ar', 'طلبك {order_number} جاهز.'),
 ('order_out_for_delivery', 'en', 'Your order {order_number} is out for delivery.'),
 ('order_out_for_delivery', 'ar', 'طلبك {order_number} خرج للتوصيل.'),
 ('order_delivered', 'en', 'Your order {order_number} was delivered. Enjoy! Thank you for choosing Melty Desserts.'),
 ('order_delivered', 'ar', 'تم توصيل طلبك {order_number}. بالهنا والشفا! شكراً لاختيارك ميلتي ديزرتس.'),
 ('order_cancelled', 'en', 'Hello! We''re sorry, but your Melty Desserts order {order_number} has been cancelled due to: {reason}. We apologize for the inconvenience and appreciate your understanding.'),
 ('order_cancelled', 'ar', 'أهلاً! للأسف تم إلغاء طلبك {order_number} من ميلتي ديزرتس بسبب: {reason}. نعتذر عن الإزعاج ونقدّر تفهمك.')
on conflict (key, locale) do nothing;

-- ---------------------------------------------------------------------------------------------------------------------
-- Function privileges (explicit allow-list; PUBLIC has none).
-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function public.compute_quote(jsonb, uuid, text) from public, anon, authenticated;
revoke all on function public.place_order(jsonb) from public, anon, authenticated;
revoke all on function public.record_payment_proof(uuid, text, text, text, bigint, text, text) from public, anon, authenticated;
revoke all on function public.verify_payment(uuid, text, text) from public, anon;
revoke all on function public.orders_restock_on_cancel() from public, anon, authenticated;
revoke all on function public.orders_enqueue_notifications() from public, anon, authenticated;
grant execute on function public.compute_quote(jsonb, uuid, text) to service_role;
grant execute on function public.place_order(jsonb) to service_role;
grant execute on function public.record_payment_proof(uuid, text, text, text, bigint, text, text) to service_role;
grant execute on function public.verify_payment(uuid, text, text) to authenticated;
