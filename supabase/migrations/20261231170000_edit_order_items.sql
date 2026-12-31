-- Staff can change what is IN an order after it was placed ("add one more box for me"): change a quantity, add a product, remove a line.
-- The order keeps its number, customer, address, delivery fee and discount; the subtotal and total follow the lines, and so does the receipt.
-- Existing lines keep the price the customer was given; added products get today's price. Stock moves with every change, and every
-- change is logged (who, when, what). Same limits as adjust_order: never after delivery or cancellation, and an InstaPay order only
-- before the customer has transferred money. ADDITIVE: one new table, one new function, two guards that learn about it.

create table public.order_item_changes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null,                         -- no foreign key: a removed line stays in the log
  product_name_en text not null,
  product_name_ar text,
  variant_label text,
  old_quantity int not null check (old_quantity >= 0),   -- 0 = the line was added
  new_quantity int not null check (new_quantity >= 0),   -- 0 = the line was removed
  unit_price numeric(10,2) not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_txid bigint not null default txid_current(),
  created_at timestamptz not null default now()
);
create index order_item_changes_order_idx on public.order_item_changes(order_id, created_at);
create trigger order_item_changes_immutable before update or delete on public.order_item_changes for each row execute function public.block_mutation();
create trigger audit_order_item_changes after insert on public.order_item_changes for each row execute function public.audit_row_change();
alter table public.order_item_changes enable row level security;
revoke all on public.order_item_changes from anon, authenticated;
grant select on public.order_item_changes to authenticated;
create policy order_item_changes_read on public.order_item_changes for select to authenticated using ((select public.has_permission('orders.view')));

-- Order lines stay read-only, except for a line whose change was logged in this same transaction (only edit_order_items can log one).
create function public.guard_order_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.order_item_changes c where c.order_item_id = old.id and c.created_txid = txid_current()) then
    raise exception '% on % is not allowed (append-only)', tg_op, tg_table_name using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if (to_jsonb(new) - 'quantity' - 'line_total') is distinct from (to_jsonb(old) - 'quantity' - 'line_total') then
    raise exception 'only the quantity of an order line can change' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_order_item() from public, anon, authenticated;
drop trigger order_items_immutable on public.order_items;
create trigger order_items_immutable before update or delete on public.order_items for each row execute function public.guard_order_item();

-- Same function as before; only the subtotal/total rule at the top is new.
create or replace function public.orders_before_update() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  trusted boolean := public.is_trusted_context();
  ok boolean;
  verification_step boolean;
  adjusting boolean;
  editing boolean;
begin
  -- Price fields change only through adjust_order(): it logs the adjustment in this same transaction first.
  adjusting := exists (select 1 from public.order_adjustments a where a.order_id = new.id and a.created_txid = txid_current());
  -- The subtotal changes only through edit_order_items(), which logs every changed line in this same transaction first.
  editing := exists (select 1 from public.order_item_changes c where c.order_id = new.id and c.created_txid = txid_current());
  if (new.id, new.order_number, new.created_at, new.payment_method, new.source, new.customer_id,
      new.loyalty_discount, new.loyalty_points_redeemed, new.idempotency_key)
     is distinct from
     (old.id, old.order_number, old.created_at, old.payment_method, old.source, old.customer_id,
      old.loyalty_discount, old.loyalty_points_redeemed, old.idempotency_key) then
    raise exception 'order identity and financial fields are immutable' using errcode = '42501';
  end if;
  if (not adjusting and (new.delivery_fee, new.discount) is distinct from (old.delivery_fee, old.discount))
     or (not editing and new.subtotal is distinct from old.subtotal)
     or (not adjusting and not editing and new.total is distinct from old.total) then
    raise exception 'order identity and financial fields are immutable' using errcode = '42501';
  end if;

  if new.status = 'CANCELLED' and old.status <> 'CANCELLED' then
    if not (trusted or public.has_permission('orders.cancel')) then
      raise exception 'not allowed to cancel orders' using errcode = '42501';
    end if;
    if new.cancellation_reason_code is null and coalesce(btrim(new.cancellation_reason), '') = '' then
      raise exception 'a cancellation reason is required';
    end if;
    new.cancelled_at := now();
    new.cancelled_by := auth.uid();
    if old.payment_method = 'INSTAPAY' and old.payment_status = 'PAID' then
      new.payment_status := 'REFUND_REVIEW';           -- money was received: force refund review
    end if;
  elsif old.status = 'CANCELLED' and (new.cancelled_at is distinct from old.cancelled_at or new.cancelled_by is distinct from old.cancelled_by
        or new.cancellation_reason is distinct from old.cancellation_reason or new.cancellation_reason_code is distinct from old.cancellation_reason_code) then
    raise exception 'cancellation record is immutable';
  end if;

  if new.status is distinct from old.status then
    ok := case old.status
      when 'AWAITING_PAYMENT' then new.status in ('AWAITING_PAYMENT_VERIFICATION','CANCELLED')
      when 'AWAITING_PAYMENT_VERIFICATION' then new.status in ('CONFIRMED','AWAITING_PAYMENT','CANCELLED')
      when 'CONFIRMED' then new.status in ('PREPARING','CANCELLED')
      when 'PREPARING' then new.status in ('READY_FOR_DELIVERY','CANCELLED')
      when 'READY_FOR_DELIVERY' then new.status in ('OUT_FOR_DELIVERY','CANCELLED')
      when 'OUT_FOR_DELIVERY' then new.status in ('DELIVERED','CANCELLED')
      else false end;
    if not ok then raise exception 'invalid status transition % -> %', old.status, new.status; end if;

    if new.status <> 'CANCELLED' then
      verification_step := old.status = 'AWAITING_PAYMENT_VERIFICATION';
      if verification_step then
        if not (trusted or public.has_permission('payments.verify')) then
          raise exception 'only a payment verifier can resolve payment verification' using errcode = '42501';
        end if;
      elsif old.status = 'AWAITING_PAYMENT' then
        if not (trusted or public.has_permission('payments.verify') or public.has_permission('orders.update_status')) then
          raise exception 'not allowed to change order status' using errcode = '42501';
        end if;
      elsif not (trusted or public.has_permission('orders.update_status')) then
        raise exception 'not allowed to change order status' using errcode = '42501';
      end if;
    end if;

    if new.status = 'AWAITING_PAYMENT_VERIFICATION' and new.payment_status <> 'AWAITING_VERIFICATION' then
      raise exception 'proof must be recorded before awaiting verification';
    end if;
    if old.status = 'AWAITING_PAYMENT_VERIFICATION' and new.status = 'AWAITING_PAYMENT' and new.payment_status <> 'REJECTED' then
      raise exception 'returning to AWAITING_PAYMENT requires a rejected payment';
    end if;
    if new.payment_method = 'INSTAPAY'
       and new.status in ('CONFIRMED','PREPARING','READY_FOR_DELIVERY','OUT_FOR_DELIVERY','DELIVERED')
       and new.payment_status <> 'PAID' then
      raise exception 'InstaPay payment is not verified; order cannot be accepted or prepared';
    end if;
  end if;

  if new.payment_status is distinct from old.payment_status then
    ok := case old.payment_status
      when 'UNPAID' then new.payment_status in ('AWAITING_VERIFICATION','PAID')
      when 'AWAITING_VERIFICATION' then new.payment_status in ('PAID','REJECTED')
      when 'REJECTED' then new.payment_status in ('AWAITING_VERIFICATION')
      when 'PAID' then new.payment_status in ('REFUND_REVIEW')
      when 'REFUND_REVIEW' then new.payment_status in ('REFUNDED','PAID')
      else false end;
    if not ok then raise exception 'invalid payment transition % -> %', old.payment_status, new.payment_status; end if;

    if new.payment_method = 'INSTAPAY' and new.payment_status = 'PAID' and old.payment_status <> 'REFUND_REVIEW' then
      if not exists (select 1 from public.payment_verification_logs l
                     where l.order_id = new.id and l.action = 'CONFIRMED' and l.created_txid = txid_current()) then
        raise exception 'InstaPay cannot be marked PAID without a verifier confirmation' using errcode = '42501';
      end if;
    elsif new.payment_status = 'REJECTED' then
      if not exists (select 1 from public.payment_verification_logs l
                     where l.order_id = new.id and l.action = 'REJECTED' and l.created_txid = txid_current()) then
        raise exception 'rejection requires a verifier decision' using errcode = '42501';
      end if;
    elsif new.payment_method = 'COD' and new.payment_status = 'PAID' then
      if new.status <> 'DELIVERED' then raise exception 'COD is marked paid on delivery'; end if;
      if not (trusted or public.has_permission('orders.update_status') or public.has_permission('payments.verify')) then
        raise exception 'not allowed' using errcode = '42501';
      end if;
    elsif new.payment_status = 'AWAITING_VERIFICATION' then
      if not (trusted or public.has_permission('payments.verify')) then
        raise exception 'not allowed to record a proof submission' using errcode = '42501';
      end if;
    elsif new.payment_status in ('REFUND_REVIEW','REFUNDED') or (old.payment_status = 'REFUND_REVIEW') then
      if not (trusted or public.has_permission('payments.refund_record')
              or (new.payment_status = 'REFUND_REVIEW' and new.status = 'CANCELLED')) then
        raise exception 'not allowed to handle refunds' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;

-- p_items: [{item_id, qty}] new quantity of existing lines (0 removes the line). p_add: [{variant_id, qty, picks}] products to add.
-- p_seen: the order's updated_at when the page was opened, so a double click or a second person cannot apply a change twice.
create function public.edit_order_items(p_order uuid, p_items jsonb, p_add jsonb, p_seen timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders; it public.order_items; r record; v_line jsonb; v_quote jsonb; v_issues jsonb;
  v_uid uuid := auth.uid(); v_label text; v_id uuid; v_cur int; v_sub numeric(10,2); v_changed boolean := false; v_before jsonb;
begin
  if not (public.is_trusted_context() or public.has_permission('orders.adjust_price')) then
    raise exception 'not allowed to edit orders' using errcode = '42501';
  end if;
  p_items := coalesce(p_items, '[]'::jsonb); p_add := coalesce(p_add, '[]'::jsonb);
  if jsonb_typeof(p_items) <> 'array' or jsonb_typeof(p_add) <> 'array' then raise exception 'INVALID_QTY' using errcode = 'P0001'; end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001'; end if;
  if p_seen is not null and p_seen is distinct from o.updated_at then raise exception 'ORDER_CHANGED' using errcode = 'P0001'; end if;
  if o.status in ('CANCELLED', 'DELIVERED') or (o.payment_method = 'INSTAPAY' and o.status <> 'AWAITING_PAYMENT') then
    raise exception 'ORDER_LOCKED' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_object_agg(q.variant_id, q.n), '{}'::jsonb) into v_before
    from (select variant_id, sum(quantity)::int as n from public.order_items where order_id = p_order group by variant_id) q;

  -- 1. lines already on the order: same price as before, new quantity
  for r in select (e ->> 'item_id')::uuid as item_id, (e ->> 'qty')::int as qty from jsonb_array_elements(p_items) e loop
    select * into it from public.order_items where id = r.item_id and order_id = p_order;
    if not found or r.qty is null or r.qty < 0 or r.qty > 99 then raise exception 'INVALID_QTY' using errcode = 'P0001'; end if;
    continue when r.qty = it.quantity;
    insert into public.order_item_changes (order_id, order_item_id, product_name_en, product_name_ar, variant_label, old_quantity, new_quantity, unit_price, created_by)
    values (p_order, it.id, it.product_name_en, it.product_name_ar, it.variant_label, it.quantity, r.qty, it.unit_price, v_uid);
    v_changed := true;
    if r.qty = 0 then
      delete from public.order_item_costs where order_item_id = it.id;
      delete from public.order_items where id = it.id;
    else
      update public.order_items set quantity = r.qty, line_total = unit_price * r.qty where id = it.id;
    end if;
  end loop;

  -- 2. added products: priced and checked by the same function as the shop (offers, paused products, box contents)
  if jsonb_array_length(p_add) > 0 then
    v_quote := public.compute_quote(p_add, null);
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_issues from jsonb_array_elements(v_quote -> 'issues') x where x ? 'variant_id';   -- delivery is not being priced here
    if jsonb_array_length(v_issues) > 0 then raise exception 'ORDER_ISSUES' using errcode = 'P0001', detail = v_issues::text; end if;
    for v_line in select * from jsonb_array_elements(v_quote -> 'lines') loop
      v_label := nullif(concat_ws(' · ',
        case when o.customer_locale = 'ar' then coalesce(v_line ->> 'label_ar', v_line ->> 'label_en') else coalesce(v_line ->> 'label_en', v_line ->> 'label_ar') end,
        case when o.customer_locale = 'ar' then v_line ->> 'choices_ar' else v_line ->> 'choices_en' end), '');
      -- the very same product at the same price joins its line instead of making a second one
      select * into it from public.order_items where order_id = p_order and variant_id = (v_line ->> 'variant_id')::uuid
         and variant_label is not distinct from v_label and unit_price = (v_line ->> 'unit_price')::numeric
         and quantity + (v_line ->> 'qty')::int <= 99 limit 1;
      v_id := case when found then it.id else gen_random_uuid() end;
      insert into public.order_item_changes (order_id, order_item_id, product_name_en, product_name_ar, variant_label, old_quantity, new_quantity, unit_price, created_by)
      values (p_order, v_id, v_line ->> 'name_en', v_line ->> 'name_ar', v_label, coalesce(it.quantity, 0), coalesce(it.quantity, 0) + (v_line ->> 'qty')::int, (v_line ->> 'unit_price')::numeric, v_uid);
      if it.id is not null then
        update public.order_items set quantity = quantity + (v_line ->> 'qty')::int, line_total = unit_price * (quantity + (v_line ->> 'qty')::int) where id = it.id;
      else
        insert into public.order_items (id, order_id, variant_id, product_id, product_name_en, product_name_ar, variant_label, sku, unit_price, quantity, line_total)
        values (v_id, p_order, (v_line ->> 'variant_id')::uuid, (v_line ->> 'product_id')::uuid, v_line ->> 'name_en', v_line ->> 'name_ar', v_label,
          v_line ->> 'sku', (v_line ->> 'unit_price')::numeric, (v_line ->> 'qty')::int, (v_line ->> 'line_total')::numeric);
      end if;
      v_changed := true;
    end loop;
  end if;

  if not v_changed then raise exception 'NO_CHANGE' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.order_items where order_id = p_order) then raise exception 'EMPTY_ORDER' using errcode = 'P0001'; end if;

  -- 3. stock follows the difference, in a fixed order (no deadlocks); not enough stock undoes everything
  for r in
    select k.vid, coalesce(n.n, 0) - coalesce((v_before ->> k.vid::text)::int, 0) as delta
      from (select x::uuid as vid from jsonb_object_keys(v_before) x union select variant_id from public.order_items where order_id = p_order) k
      left join (select variant_id, sum(quantity)::int as n from public.order_items where order_id = p_order group by variant_id) n on n.variant_id = k.vid
     order by k.vid
  loop
    continue when r.delta = 0;
    select quantity into v_cur from public.inventory where variant_id = r.vid for update;
    if v_cur is null or v_cur < r.delta then
      raise exception 'ORDER_ISSUES' using errcode = 'P0001', detail = jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'INSUFFICIENT_STOCK', 'available', coalesce(v_cur, 0)))::text;
    end if;
    update public.inventory set quantity = v_cur - r.delta, updated_at = now() where variant_id = r.vid;
    insert into public.inventory_movements (variant_id, movement_type, previous_quantity, new_quantity, delta, reason, order_id, created_by)
    values (r.vid, case when r.delta > 0 then 'SALE' else 'RETURN' end, v_cur, v_cur - r.delta, -r.delta, 'order ' || o.order_number || ' edited', p_order, v_uid);
  end loop;

  select sum(line_total) into v_sub from public.order_items where order_id = p_order;
  if v_sub + o.delivery_fee - o.discount - o.loyalty_discount < 0 then raise exception 'INVALID_AMOUNT' using errcode = 'P0001'; end if;
  update public.orders set subtotal = v_sub, total = v_sub + o.delivery_fee - o.discount - o.loyalty_discount where id = p_order returning * into o;
  return jsonb_build_object('order_id', o.id, 'subtotal', o.subtotal, 'total', o.total);
end $$;
revoke all on function public.edit_order_items(uuid, jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.edit_order_items(uuid, jsonb, jsonb, timestamptz) to authenticated, service_role;
