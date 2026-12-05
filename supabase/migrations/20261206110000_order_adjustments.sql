-- Per-order price adjustment: staff can waive/change the delivery fee or add a discount on ONE order.
-- Every change is logged (who, when, why, old/new amounts) and totals stay consistent. InstaPay orders can be adjusted only
-- before the customer has transferred money, so the amount they were asked to pay never changes afterwards.

insert into public.permissions (key, description) values ('orders.adjust_price', 'Change delivery fee or add a discount on a single order');
insert into public.role_permissions (role_id, permission_key)
select r.id, 'orders.adjust_price' from public.roles r where r.key in ('admin', 'order_manager');

create table public.order_adjustments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  reason text not null check (length(btrim(reason)) > 0),
  old_delivery_fee numeric(10,2) not null, new_delivery_fee numeric(10,2) not null,
  old_discount numeric(10,2) not null, new_discount numeric(10,2) not null,
  old_total numeric(10,2) not null, new_total numeric(10,2) not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_txid bigint not null default txid_current(),
  created_at timestamptz not null default now()
);
create index order_adjustments_order_idx on public.order_adjustments(order_id, created_at);
create trigger order_adjustments_immutable before update or delete on public.order_adjustments for each row execute function public.block_mutation();
create trigger audit_order_adjustments after insert on public.order_adjustments for each row execute function public.audit_row_change();
alter table public.order_adjustments enable row level security;
grant select on public.order_adjustments to authenticated;
create policy order_adjustments_read on public.order_adjustments for select to authenticated using ((select public.has_permission('orders.view')));

create or replace function public.orders_before_update() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  trusted boolean := public.is_trusted_context();
  ok boolean;
  verification_step boolean;
  adjusting boolean;
begin
  -- Price fields change only through adjust_order(): it logs the adjustment in this same transaction first.
  adjusting := exists (select 1 from public.order_adjustments a where a.order_id = new.id and a.created_txid = txid_current());
  if (new.id, new.order_number, new.created_at, new.payment_method, new.source, new.customer_id, new.subtotal,
      new.loyalty_discount, new.loyalty_points_redeemed, new.idempotency_key)
     is distinct from
     (old.id, old.order_number, old.created_at, old.payment_method, old.source, old.customer_id, old.subtotal,
      old.loyalty_discount, old.loyalty_points_redeemed, old.idempotency_key) then
    raise exception 'order identity and financial fields are immutable' using errcode = '42501';
  end if;
  if not adjusting and (new.delivery_fee, new.discount, new.total) is distinct from (old.delivery_fee, old.discount, old.total) then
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

create function public.adjust_order(p_order uuid, p_delivery_fee numeric, p_extra_discount numeric, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_uid uuid := auth.uid(); v_fee numeric; v_disc numeric; v_total numeric;
begin
  if v_uid is null or not public.has_permission('orders.adjust_price') then
    raise exception 'not allowed to adjust prices' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'REASON_REQUIRED' using errcode = 'P0001'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001'; end if;
  if o.status in ('CANCELLED', 'DELIVERED') or (o.payment_method = 'INSTAPAY' and o.status <> 'AWAITING_PAYMENT') then
    raise exception 'ORDER_LOCKED' using errcode = 'P0001';
  end if;
  if coalesce(p_delivery_fee, 0) < 0 or coalesce(p_extra_discount, 0) < 0 then raise exception 'INVALID_AMOUNT' using errcode = 'P0001'; end if;
  v_fee := round(coalesce(p_delivery_fee, o.delivery_fee), 2);
  v_disc := o.discount + round(coalesce(p_extra_discount, 0), 2);
  v_total := o.subtotal + v_fee - v_disc - o.loyalty_discount;
  if v_total < 0 then raise exception 'INVALID_AMOUNT' using errcode = 'P0001'; end if;
  if v_fee = o.delivery_fee and v_disc = o.discount then raise exception 'NO_CHANGE' using errcode = 'P0001'; end if;
  insert into public.order_adjustments (order_id, reason, old_delivery_fee, new_delivery_fee, old_discount, new_discount, old_total, new_total, created_by)
  values (p_order, btrim(p_reason), o.delivery_fee, v_fee, o.discount, v_disc, o.total, v_total, v_uid);
  update public.orders set delivery_fee = v_fee, discount = v_disc, total = v_total where id = p_order;
  return jsonb_build_object('order_id', p_order, 'delivery_fee', v_fee, 'discount', v_disc, 'total', v_total);
end $$;
revoke all on function public.adjust_order(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.adjust_order(uuid, numeric, numeric, text) to authenticated;
