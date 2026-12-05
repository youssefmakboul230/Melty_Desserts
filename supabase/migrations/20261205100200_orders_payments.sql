-- Milestone 2.3: orders, payments, payment proofs, and DB-level business-rule guards.
-- Orders are created only by trusted server code (RPC added in Milestone 4). Orders are never deleted (soft-cancel only).

create sequence public.order_number_seq start 10001;

create table public.cancellation_reasons (
  code text primary key check (code ~ '^[a-z_]+$'),
  label_en text not null,
  label_ar text not null,
  is_active boolean not null default true,
  display_order int not null default 0
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('MD-' || nextval('public.order_number_seq')::text),
  customer_id uuid not null references public.customers(id) on delete restrict,
  source public.order_source not null default 'WEBSITE',
  status public.order_status not null,
  payment_method public.payment_method not null,
  payment_status public.payment_status not null default 'UNPAID',
  customer_name text not null,
  phone text not null,
  whatsapp_number text,
  delivery_zone_id uuid references public.delivery_zones(id) on delete set null,
  delivery_zone_name text not null,                    -- snapshot
  address_line text not null,
  address_details text,
  customer_notes text,
  subtotal numeric(10,2) not null check (subtotal >= 0),
  delivery_fee numeric(10,2) not null check (delivery_fee >= 0),
  discount numeric(10,2) not null default 0 check (discount >= 0),
  loyalty_points_redeemed int not null default 0 check (loyalty_points_redeemed >= 0),
  loyalty_discount numeric(10,2) not null default 0 check (loyalty_discount >= 0),
  total numeric(10,2) not null check (total >= 0),
  check (total = subtotal + delivery_fee - discount - loyalty_discount),
  idempotency_key text unique,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancellation_reason_code text references public.cancellation_reasons(code),
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_customer_idx on public.orders(customer_id, created_at desc);
create index orders_status_idx on public.orders(status, created_at desc);
create index orders_created_idx on public.orders(created_at desc);
create index orders_payment_idx on public.orders(payment_method, payment_status);
create index orders_phone_idx on public.orders(phone);
create trigger orders_updated before update on public.orders for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name_en text not null,                       -- snapshots: later catalog edits never alter history
  product_name_ar text,
  variant_label text,
  sku text not null,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  quantity int not null check (quantity > 0),
  line_total numeric(10,2) not null,
  check (line_total = unit_price * quantity)
);
create index order_items_order_idx on public.order_items(order_id);
create index order_items_variant_idx on public.order_items(variant_id);

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  from_status public.order_status,
  to_status public.order_status not null,
  changed_by uuid references public.profiles(id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history(order_id, created_at);

create table public.order_notes (                      -- internal; never visible to customers
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  note text not null check (length(btrim(note)) > 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index order_notes_order_idx on public.order_notes(order_id);

create table public.order_access_tokens (              -- guest order-page access; hash only; service role only
  order_id uuid primary key references public.orders(id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now()
);

create table public.payments (                         -- money-event ledger (append-only by convention; audited)
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  kind text not null check (kind in ('PAYMENT_VERIFIED','COD_COLLECTED','REFUND_RECORDED')),
  amount numeric(10,2) not null check (amount > 0),
  reference text,
  note text,
  recorded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index payments_order_idx on public.payments(order_id);

create table public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete restrict,   -- null = unmatched-review queue
  claimed_order_ref text,
  source text not null check (source in ('WEBSITE','WHATSAPP','ADMIN')),
  status public.proof_status not null default 'SUBMITTED',
  storage_bucket text not null default 'payment-proofs',
  storage_path text,                                   -- null after retention deletes the image; record kept
  file_deleted_at timestamptz,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes > 0),
  sha256 text,
  whatsapp_message_id text unique,
  whatsapp_from text,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  review_notes text,
  check (status in ('SUBMITTED','SUPERSEDED') or (reviewed_by is not null and reviewed_at is not null))
);
create index payment_proofs_order_idx on public.payment_proofs(order_id);
create index payment_proofs_unmatched_idx on public.payment_proofs(submitted_at) where order_id is null;
create unique index payment_proofs_dedupe on public.payment_proofs(order_id, sha256) where order_id is not null and sha256 is not null;

create table public.payment_verification_logs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  proof_id uuid references public.payment_proofs(id) on delete set null,
  action text not null check (action in ('CONFIRMED','REJECTED','REQUESTED_NEW')),
  performed_by uuid not null references public.profiles(id) on delete restrict,
  notes text,
  created_txid bigint not null default txid_current(),
  created_at timestamptz not null default now()
);
create index pvl_order_idx on public.payment_verification_logs(order_id, created_at);

-- A verification decision can only be written by a real, authorized person (never by the service role / webhooks).
create function public.guard_verification_log() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or new.performed_by <> auth.uid() or not public.has_permission('payments.verify') then
    raise exception 'only an authorized payment verifier can record a verification decision' using errcode = '42501';
  end if;
  new.created_txid := txid_current();
  return new;
end $$;
create trigger pvl_guard before insert on public.payment_verification_logs for each row execute function public.guard_verification_log();
create function public.block_mutation() returns trigger language plpgsql set search_path = '' as $$
begin raise exception '% on % is not allowed (append-only)', tg_op, tg_table_name using errcode = '42501'; end $$;
create trigger pvl_immutable before update or delete on public.payment_verification_logs for each row execute function public.block_mutation();
create trigger status_history_immutable before update or delete on public.order_status_history for each row execute function public.block_mutation();
create trigger inventory_movements_immutable before update or delete on public.inventory_movements for each row execute function public.block_mutation();

-- INSERT rules
create function public.orders_before_insert() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.payment_status <> 'UNPAID' then raise exception 'new orders must start UNPAID'; end if;
  if new.payment_method = 'COD' and new.status <> 'CONFIRMED' then
    raise exception 'COD orders are CONFIRMED immediately on placement';
  end if;
  if new.payment_method = 'INSTAPAY' and new.status <> 'AWAITING_PAYMENT' then
    raise exception 'InstaPay orders must start AWAITING_PAYMENT';
  end if;
  return new;
end $$;
create trigger orders_insert_guard before insert on public.orders for each row execute function public.orders_before_insert();

-- UPDATE rules: immutability, status machine, payment machine, permission gates.
create function public.orders_before_update() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  trusted boolean := public.is_trusted_context();
  ok boolean;
  verification_step boolean;
begin
  if (new.id, new.order_number, new.created_at, new.payment_method, new.source, new.customer_id, new.subtotal,
      new.delivery_fee, new.discount, new.loyalty_discount, new.loyalty_points_redeemed, new.total, new.idempotency_key)
     is distinct from
     (old.id, old.order_number, old.created_at, old.payment_method, old.source, old.customer_id, old.subtotal,
      old.delivery_fee, old.discount, old.loyalty_discount, old.loyalty_points_redeemed, old.total, old.idempotency_key) then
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
create trigger orders_update_guard before update on public.orders for each row execute function public.orders_before_update();

create function public.orders_record_history() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, reason)
    values (new.id, null, new.status, auth.uid(), 'order placed');
  elsif new.status is distinct from old.status then
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, reason)
    values (new.id, old.status, new.status, auth.uid(), coalesce(nullif(new.cancellation_reason, ''), new.cancellation_reason_code));
  end if;
  return null;
end $$;
create trigger orders_history after insert or update on public.orders for each row execute function public.orders_record_history();

-- Never delete orders or their lines.
create trigger orders_no_delete before delete on public.orders for each row execute function public.block_mutation();
create trigger order_items_immutable before update or delete on public.order_items for each row execute function public.block_mutation();

insert into public.cancellation_reasons (code, label_en, label_ar, display_order) values
 ('customer_request','Customer requested cancellation','بناءً على طلب العميل',1),
 ('out_of_stock','Item out of stock','المنتج غير متوفر',2),
 ('payment_not_received','Payment not received','لم يتم استلام المبلغ',3),
 ('unreachable','Customer unreachable','تعذّر الوصول للعميل',4),
 ('delivery_unavailable','Delivery not possible to this area','التوصيل غير متاح لهذه المنطقة',5),
 ('other','Other','أخرى',6);
