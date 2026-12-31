-- ===== 20261205100000_foundation_rbac.sql =====
-- Milestone 2.1: foundation, helpers, RBAC, profiles.
-- Security stance: anon/authenticated get NO default table or function privileges; everything is granted explicitly.

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

create type public.order_status as enum ('AWAITING_PAYMENT','AWAITING_PAYMENT_VERIFICATION','CONFIRMED','PREPARING','READY_FOR_DELIVERY','OUT_FOR_DELIVERY','DELIVERED','CANCELLED');
create type public.payment_method as enum ('COD','INSTAPAY');
create type public.payment_status as enum ('UNPAID','AWAITING_VERIFICATION','PAID','REJECTED','REFUND_REVIEW','REFUNDED');
create type public.order_source as enum ('WEBSITE','WHATSAPP','ADMIN');
create type public.proof_status as enum ('SUBMITTED','ACCEPTED','REJECTED','SUPERSEDED');

create function public.set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

-- Trusted = server-side service role (or a direct admin DB session such as a migration). Never anon/authenticated.
create function public.is_trusted_context() returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is null and (
    auth.role() = 'service_role'
    or (auth.role() is null and session_user in ('postgres','supabase_admin','service_role'))
  )
$$;

create table public.roles (
  id smallint generated always as identity primary key,
  key text not null unique,
  name_en text not null,
  name_ar text not null,
  created_at timestamptz not null default now()
);
create table public.permissions (
  key text primary key,
  description text not null
);
create table public.role_permissions (
  role_id smallint not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  locale text not null default 'en' check (locale in ('en','ar')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id smallint not null references public.roles(id) on delete restrict,
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role_id)
);
create index user_roles_role_idx on public.user_roles(role_id);
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

-- Authorization primitives (SECURITY DEFINER so RLS policies can call them without recursion).
create function public.has_permission(p text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select true from public.profiles pr
    where pr.id = auth.uid() and pr.is_active
      and exists (
        select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
        where ur.user_id = pr.id
          and (r.key = 'super_admin' or exists (
            select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = p))
      )
  ), false)
$$;
create function public.is_super_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select true from public.profiles pr
    where pr.id = auth.uid() and pr.is_active
      and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
                  where ur.user_id = pr.id and r.key = 'super_admin')
  ), false)
$$;
create function public.is_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select true from public.profiles pr where pr.id = auth.uid() and pr.is_active
    and exists (select 1 from public.user_roles ur where ur.user_id = pr.id)), false)
$$;
create function public.my_permissions() returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(case
    when public.is_super_admin() then (select array_agg(key order by key) from public.permissions)
    else (select array_agg(distinct rp.permission_key order by rp.permission_key)
          from public.user_roles ur join public.role_permissions rp on rp.role_id = ur.role_id
          join public.profiles pr on pr.id = ur.user_id and pr.is_active
          where ur.user_id = auth.uid())
  end, '{}')
$$;
grant execute on function public.has_permission(text), public.is_super_admin(), public.is_staff(), public.my_permissions() to authenticated, service_role;
grant execute on function public.is_trusted_context() to authenticated, service_role;

-- New auth user -> profile only. NEVER assigns a role.
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, locale)
  values (new.id, nullif(left(new.raw_user_meta_data->>'full_name', 120), ''),
          case when new.raw_user_meta_data->>'locale' = 'ar' then 'ar' else 'en' end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Guards against privilege escalation
create function public.guard_profile_update() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id then raise exception 'profile id is immutable'; end if;
  if new.is_active is distinct from old.is_active
     and not (public.is_trusted_context() or public.has_permission('staff.manage')) then
    raise exception 'not allowed to change account status' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile_update();

create function public.guard_user_roles() returns trigger language plpgsql security definer set search_path = '' as $$
declare r_key text; remaining int;
begin
  if tg_op = 'UPDATE' then raise exception 'user_roles rows are immutable; delete and re-insert'; end if;
  select key into r_key from public.roles where id = coalesce(new.role_id, old.role_id);
  if r_key = 'super_admin' and not (public.is_trusted_context() or public.is_super_admin()) then
    raise exception 'only a super admin can grant or revoke super_admin' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if not (public.is_trusted_context() or public.has_permission('staff.manage')) then
      raise exception 'not allowed to grant roles' using errcode = '42501';
    end if;
    new.granted_by := coalesce(auth.uid(), new.granted_by);
    return new;
  end if;
  -- DELETE
  if r_key = 'super_admin' then
    select count(*) into remaining from public.user_roles where role_id = old.role_id and user_id <> old.user_id;
    if remaining = 0 and pg_trigger_depth() = 1 then raise exception 'cannot remove the last super admin'; end if;
  end if;
  return old;
end $$;
create trigger user_roles_guard before insert or update or delete on public.user_roles for each row execute function public.guard_user_roles();

-- Seed roles and permissions (system data, not demo data)
insert into public.roles (key, name_en, name_ar) values
 ('super_admin','Super Admin','مدير عام'),('admin','Admin','مدير'),('order_manager','Order Manager','مدير الطلبات'),
 ('inventory_manager','Inventory Manager','مدير المخزون'),('customer_support','Customer Support','دعم العملاء'),
 ('finance','Finance / Payment Verifier','المالية / مراجع المدفوعات');

insert into public.permissions (key, description) values
 ('orders.view','View orders'),('orders.create','Create manual orders'),('orders.update_status','Change order status'),
 ('orders.cancel','Cancel orders'),('orders.export','Export orders'),
 ('payments.view','View payments and proofs'),('payments.verify','Confirm or reject InstaPay payments'),('payments.refund_record','Record refunds'),
 ('catalog.view','View catalog in ERP'),('catalog.manage','Manage products, categories, variants'),
 ('inventory.view','View inventory'),('inventory.manage','Adjust stock'),
 ('customers.view','View customers'),('customers.manage','Edit customers'),
 ('analytics.view','View customer analytics'),('loyalty.view','View loyalty'),('loyalty.manage','Manage loyalty'),
 ('delivery.manage','Manage delivery zones and fees'),
 ('whatsapp.view','View WhatsApp conversations'),('whatsapp.reply','Reply / take over conversations'),('whatsapp.manage','Manage WhatsApp templates and settings'),
 ('notifications.manage','Manage notification templates'),
 ('storage.view','View storage and files'),('storage.delete','Delete files'),('storage.cleanup','Run retention cleanup'),('storage.configure','Configure retention rules'),
 ('database.cleanup','Run database cleanup'),
 ('reports.view','View reports'),('reports.export','Export reports'),
 ('content.manage','Manage website content'),
 ('settings.view','View business settings'),('settings.manage','Change business settings'),('settings.manage_sensitive','Change sensitive settings (payment details)'),
 ('staff.manage','Manage staff and roles'),('audit.view','View audit logs');

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r, public.permissions p
where r.key = 'admin' and p.key not in ('staff.manage','settings.manage_sensitive','database.cleanup');

insert into public.role_permissions (role_id, permission_key)
select r.id, x.k from public.roles r join (values
 ('order_manager','orders.view'),('order_manager','orders.create'),('order_manager','orders.update_status'),('order_manager','orders.cancel'),
 ('order_manager','orders.export'),('order_manager','customers.view'),('order_manager','delivery.manage'),
 ('order_manager','inventory.view'),('order_manager','catalog.view'),('order_manager','whatsapp.view'),('order_manager','whatsapp.reply'),
 ('inventory_manager','catalog.view'),('inventory_manager','inventory.view'),('inventory_manager','inventory.manage'),('inventory_manager','reports.view'),
 ('customer_support','orders.view'),('customer_support','customers.view'),('customer_support','customers.manage'),('customer_support','whatsapp.view'),
 ('customer_support','whatsapp.reply'),('customer_support','catalog.view'),('customer_support','loyalty.view'),
 ('finance','orders.view'),('finance','orders.export'),('finance','payments.view'),('finance','payments.verify'),('finance','payments.refund_record'),
 ('finance','reports.view'),('finance','reports.export'),('finance','analytics.view')
) as x(rk, k) on x.rk = r.key;

-- ===== 20261205100100_catalog_inventory_customers.sql =====
-- Milestone 2.2: catalog, inventory, delivery, customers, carts.
-- Model: every sellable item is a variant (a product always has >= 1 variant); price/SKU/stock live on the variant.

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  display_order int not null default 0,
  is_active boolean not null default true,
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.category_translations (
  category_id uuid not null references public.categories(id) on delete cascade,
  locale text not null check (locale in ('en','ar')),
  name text not null check (length(name) between 1 and 120),
  description text,
  primary key (category_id, locale)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','INACTIVE','ARCHIVED')),
  is_featured boolean not null default false,
  is_best_seller boolean not null default false,
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_status_order_idx on public.products(status, display_order);
create table public.product_translations (
  product_id uuid not null references public.products(id) on delete cascade,
  locale text not null check (locale in ('en','ar')),
  name text not null check (length(name) between 1 and 200),
  description text,
  ingredients text,
  allergens text,
  storage_instructions text,
  primary key (product_id, locale)
);
create table public.product_categories (
  product_id uuid not null references public.products(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  primary key (product_id, category_id)
);
create index product_categories_category_idx on public.product_categories(category_id);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  sku text not null unique check (length(sku) between 1 and 64),
  label_en text,
  label_ar text,
  price numeric(10,2) not null check (price >= 0),
  sale_price numeric(10,2) check (sale_price is null or (sale_price >= 0 and sale_price < price)),
  weight_grams int check (weight_grams is null or weight_grams > 0),
  is_active boolean not null default true,
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index product_variants_product_idx on public.product_variants(product_id);

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,           -- path inside the public 'product-images' bucket; original file, never transformed
  alt_en text,
  alt_ar text,
  display_order int not null default 0,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create index product_images_product_idx on public.product_images(product_id, display_order);
create unique index product_images_one_primary on public.product_images(product_id) where is_primary;

create table public.inventory (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  quantity int not null default 0 check (quantity >= 0),
  low_stock_threshold int not null default 5 check (low_stock_threshold >= 0),
  updated_at timestamptz not null default now()
);
create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  movement_type text not null check (movement_type in ('RECEIVE','SALE','CANCEL_RESTOCK','MANUAL_CORRECTION','DAMAGE','RETURN')),
  previous_quantity int not null check (previous_quantity >= 0),
  new_quantity int not null check (new_quantity >= 0),
  delta int not null,
  reason text,
  order_id uuid,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (new_quantity - previous_quantity = delta)
);
create index inventory_movements_variant_idx on public.inventory_movements(variant_id, created_at desc);

create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name_en text not null,
  name_ar text not null,
  fee numeric(10,2) not null check (fee >= 0),
  free_delivery_threshold numeric(10,2) check (free_delivery_threshold is null or free_delivery_threshold > 0),
  est_minutes_min int check (est_minutes_min is null or est_minutes_min >= 0),
  est_minutes_max int check (est_minutes_max is null or est_minutes_max >= coalesce(est_minutes_min, 0)),
  is_active boolean not null default true,
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null check (length(full_name) between 1 and 160),
  phone text not null check (length(phone) between 6 and 20),
  whatsapp_number text check (whatsapp_number is null or length(whatsapp_number) between 6 and 20),
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_phone_idx on public.customers(phone);
create index customers_whatsapp_idx on public.customers(whatsapp_number);
create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  delivery_zone_id uuid references public.delivery_zones(id) on delete set null,
  address_line text not null,
  details text,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index customer_addresses_customer_idx on public.customer_addresses(customer_id);
create table public.customer_notes (            -- internal staff notes; never visible to customers
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  note text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index customer_notes_customer_idx on public.customer_notes(customer_id);

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create table public.cart_items (
  cart_id uuid not null references public.carts(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  quantity int not null check (quantity between 1 and 99),
  primary key (cart_id, variant_id)
);

-- updated_at triggers
create trigger categories_updated before update on public.categories for each row execute function public.set_updated_at();
create trigger products_updated before update on public.products for each row execute function public.set_updated_at();
create trigger variants_updated before update on public.product_variants for each row execute function public.set_updated_at();
create trigger zones_updated before update on public.delivery_zones for each row execute function public.set_updated_at();
create trigger customers_updated before update on public.customers for each row execute function public.set_updated_at();

-- Every variant gets an inventory row.
create function public.create_inventory_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.inventory (variant_id) values (new.id) on conflict do nothing; return new; end $$;
create trigger variants_inventory after insert on public.product_variants for each row execute function public.create_inventory_row();

-- Stock changes ONLY through this function: row lock => no overselling, every change recorded.
create function public.adjust_stock(p_variant uuid, p_delta int, p_type text, p_reason text default null, p_order uuid default null)
returns public.inventory_movements language plpgsql security definer set search_path = '' as $$
declare cur int; mv public.inventory_movements;
begin
  if not (public.is_trusted_context() or public.has_permission('inventory.manage')) then
    raise exception 'not allowed to adjust stock' using errcode = '42501';
  end if;
  if p_delta = 0 then raise exception 'delta must be non-zero'; end if;
  if p_type in ('MANUAL_CORRECTION','DAMAGE') and coalesce(btrim(p_reason), '') = '' then
    raise exception 'a reason is required for this adjustment';
  end if;
  select quantity into cur from public.inventory where variant_id = p_variant for update;
  if not found then raise exception 'unknown variant'; end if;
  if cur + p_delta < 0 then raise exception 'insufficient stock' using errcode = 'P0001'; end if;
  update public.inventory set quantity = cur + p_delta, updated_at = now() where variant_id = p_variant;
  insert into public.inventory_movements (variant_id, movement_type, previous_quantity, new_quantity, delta, reason, order_id, created_by)
  values (p_variant, p_type, cur, cur + p_delta, p_delta, p_reason, p_order, auth.uid()) returning * into mv;
  return mv;
end $$;
grant execute on function public.adjust_stock(uuid, int, text, text, uuid) to authenticated, service_role;

-- Inventory rows are never writable by anon/authenticated (no grants); adjust_stock is the only path.
-- Products/variants with order history cannot be deleted: order_items.variant_id is ON DELETE RESTRICT.

-- ===== 20261205100200_orders_payments.sql =====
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

-- ===== 20261205100300_platform_tables_audit.sql =====
-- Milestone 2.4: loyalty, WhatsApp, notifications, storage governance, settings, content, audit log.

create table public.loyalty_accounts (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  balance int not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
create table public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  type text not null check (type in ('EARN','REDEEM','REVERSE_EARN','REVERSE_REDEEM','ADJUST')),
  points int not null check (points <> 0),
  balance_after int not null check (balance_after >= 0),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index loyalty_tx_customer_idx on public.loyalty_transactions(customer_id, created_at desc);
create unique index loyalty_one_per_order_type on public.loyalty_transactions(order_id, type) where order_id is not null;  -- no duplicate issuance
create trigger loyalty_tx_immutable before update or delete on public.loyalty_transactions for each row execute function public.block_mutation();

create table public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  wa_id text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  display_name text,
  bot_paused boolean not null default false,          -- true = human took over; automation must stay silent
  assigned_to uuid references public.profiles(id) on delete set null,
  last_inbound_at timestamptz,                        -- drives the 24h customer-service window
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
  wa_message_id text unique,
  direction text not null check (direction in ('IN','OUT')),
  msg_type text not null,
  body text,
  media_id text,
  media_mime text,
  storage_bucket text,
  storage_path text,
  status text not null default 'RECEIVED' check (status in ('RECEIVED','SENT','DELIVERED','READ','FAILED')),
  status_updated_at timestamptz,
  order_id uuid references public.orders(id) on delete set null,
  error text,
  created_at timestamptz not null default now()
);
create index whatsapp_messages_conv_idx on public.whatsapp_messages(conversation_id, created_at);
create index whatsapp_messages_order_idx on public.whatsapp_messages(order_id);
create table public.whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,                     -- message id / status id: duplicate deliveries are rejected here
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text
);
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  locale text not null check (locale in ('en','ar')),
  body text not null,
  wa_template_name text,                              -- name of the Meta-approved template, when required
  is_active boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (key, locale)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  user_id uuid references public.profiles(id) on delete cascade,     -- staff in-app notification target
  channel text not null check (channel in ('WHATSAPP','WEBSITE')),
  template_key text not null,
  locale text not null default 'en',
  payload jsonb not null default '{}',
  status text not null default 'PENDING' check (status in ('PENDING','SENT','FAILED','SKIPPED')),
  attempts int not null default 0,
  last_error text,
  whatsapp_message_id uuid references public.whatsapp_messages(id) on delete set null,
  dedupe_key text unique,                             -- e.g. "<order_id>:cod_confirmed" => never notify twice
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notifications_pending_idx on public.notifications(created_at) where status in ('PENDING','FAILED');
create index notifications_order_idx on public.notifications(order_id);

create table public.storage_file_records (
  id uuid primary key default gen_random_uuid(),
  bucket text not null,
  path text not null,
  category text not null check (category in ('product_image','customer_upload','payment_proof','brand_asset','other')),
  size_bytes bigint not null check (size_bytes >= 0),
  mime_type text,
  sha256 text,
  order_id uuid references public.orders(id) on delete set null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  exclude_from_cleanup boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (bucket, path)
);
create index storage_files_category_idx on public.storage_file_records(category, created_at) where deleted_at is null;
create table public.storage_retention_rules (
  category text primary key check (category in ('customer_upload','payment_proof','other')),
  enabled boolean not null default false,
  retention_days int not null check (retention_days > 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.cleanup_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('FILES','DATABASE')),
  trigger_source text not null check (trigger_source in ('MANUAL','SCHEDULED')),
  dry_run boolean not null default false,
  status text not null default 'RUNNING' check (status in ('RUNNING','SUCCEEDED','FAILED')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  triggered_by uuid references public.profiles(id) on delete set null,
  files_deleted int not null default 0,
  bytes_freed bigint not null default 0,
  rows_affected int not null default 0,
  details jsonb,
  error text
);
create table public.storage_deletion_logs (
  id uuid primary key default gen_random_uuid(),
  bucket text not null,
  path text not null,
  category text,
  size_bytes bigint,
  order_id uuid,
  method text not null check (method in ('MANUAL','BULK','RETENTION')),
  reason text,
  deleted_by uuid references public.profiles(id) on delete set null,
  run_id uuid references public.cleanup_runs(id) on delete set null,
  deleted_at timestamptz not null default now()
);
create trigger storage_deletion_logs_immutable before update or delete on public.storage_deletion_logs for each row execute function public.block_mutation();

create table public.business_settings (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  value jsonb not null,
  is_public boolean not null default false,
  is_sensitive boolean not null default false,
  description text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (not (is_public and is_sensitive))
);
create table public.website_content (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_.-]+$'),
  content jsonb not null default '{}',
  is_active boolean not null default true,
  display_order int not null default 0,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Audit log: insert-only, enforced by trigger even against privileged roles.
create table public.audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id text,
  old_data jsonb,
  new_data jsonb
);
create index audit_logs_created_idx on public.audit_logs(created_at desc);
create index audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);
create index audit_logs_actor_idx on public.audit_logs(actor_id);
create trigger audit_logs_immutable before update or delete on public.audit_logs for each row execute function public.block_mutation();
create function public.block_truncate() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'TRUNCATE on % is not allowed', tg_table_name using errcode = '42501'; end $$;
create trigger audit_logs_no_truncate before truncate on public.audit_logs for each statement execute function public.block_truncate();

create function public.audit_row_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text := coalesce(tg_argv[0], 'id'); rec jsonb;
begin
  rec := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, old_data, new_data)
  values (auth.uid(), auth.role(), tg_op, tg_table_name, rec ->> k,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return null;
end $$;

create trigger audit_orders after insert or update on public.orders for each row execute function public.audit_row_change();
create trigger audit_payments after insert or update or delete on public.payments for each row execute function public.audit_row_change();
create trigger audit_payment_proofs after insert or update or delete on public.payment_proofs for each row execute function public.audit_row_change();
create trigger audit_verification after insert on public.payment_verification_logs for each row execute function public.audit_row_change();
create trigger audit_products after insert or update or delete on public.products for each row execute function public.audit_row_change();
create trigger audit_variants after insert or update or delete on public.product_variants for each row execute function public.audit_row_change();
create trigger audit_categories after insert or update or delete on public.categories for each row execute function public.audit_row_change();
create trigger audit_zones after insert or update or delete on public.delivery_zones for each row execute function public.audit_row_change();
create trigger audit_customers after insert or update or delete on public.customers for each row execute function public.audit_row_change();
create trigger audit_settings after insert or update or delete on public.business_settings for each row execute function public.audit_row_change('key');
create trigger audit_content after insert or update or delete on public.website_content for each row execute function public.audit_row_change();
create trigger audit_user_roles after insert or delete on public.user_roles for each row execute function public.audit_row_change('user_id');
create trigger audit_role_permissions after insert or delete on public.role_permissions for each row execute function public.audit_row_change('role_id');
create trigger audit_profiles after update on public.profiles for each row execute function public.audit_row_change();
create trigger audit_templates after insert or update or delete on public.message_templates for each row execute function public.audit_row_change();
create trigger audit_retention after insert or update or delete on public.storage_retention_rules for each row execute function public.audit_row_change('category');
create trigger audit_deletions after insert on public.storage_deletion_logs for each row execute function public.audit_row_change();
create trigger audit_loyalty after insert on public.loyalty_transactions for each row execute function public.audit_row_change();
create trigger audit_stock after insert on public.inventory_movements for each row execute function public.audit_row_change();

create trigger templates_updated before update on public.message_templates for each row execute function public.set_updated_at();

-- System seed data (configuration defaults, not demo data)
insert into public.business_settings (key, value, is_public, is_sensitive, description) values
 ('brand', '{"name_en":"Melty Desserts","name_ar":"ميلتي ديزرتس"}', true, false, 'Brand names'),
 ('contact', '{"whatsapp_number":"","phone":"","email":"","instagram":"","facebook":"","address_en":"","address_ar":""}', true, false, 'Public contact details'),
 ('currency', '{"code":"EGP"}', true, false, 'Store currency'),
 ('store_availability', '{"open":true,"message_en":"","message_ar":""}', true, false, 'Open/closed switch'),
 ('policies', '{"returns_en":"","returns_ar":"","privacy_en":"","privacy_ar":""}', true, false, 'Public policies'),
 ('instapay', '{"link":"","account_name":"","account_handle":"","instructions_en":"","instructions_ar":""}', false, true, 'InstaPay payment details (shown only to InstaPay customers by the server)'),
 ('loyalty', '{"enabled":false,"earn_points_per_egp":1,"points_per_redemption_unit":1000,"egp_per_redemption_unit":10,"min_redeem_points":1000,"max_redeem_percent_of_order":50}', false, false, 'Loyalty rules; single source of truth'),
 ('storage_thresholds', '{"warn_percent":70,"critical_percent":85}', false, false, 'Usage warning thresholds'),
 ('notifications', '{"whatsapp_enabled":true}', false, false, 'Notification switches');

insert into public.storage_retention_rules (category, enabled, retention_days) values
 ('payment_proof', false, 90), ('customer_upload', false, 90), ('other', false, 180);

insert into public.message_templates (key, locale, body) values
 ('order_received','en','Hello {{customer_name}}! We received your Melty Desserts order {{order_number}} (total EGP {{total}}).'),
 ('order_received','ar','أهلاً {{customer_name}}! استلمنا طلبك من ميلتي ديزرتس رقم {{order_number}} (الإجمالي {{total}} جنيه).'),
 ('cod_confirmed','en','Your Melty Desserts order {{order_number}} has been confirmed! ❤️ We''re getting it ready for you. Thank you for choosing Melty Desserts.'),
 ('cod_confirmed','ar','تم تأكيد طلبك {{order_number}} من ميلتي ديزرتس! ❤️ نجهّزه لك الآن. شكراً لاختيارك ميلتي ديزرتس.'),
 ('payment_proof_received','en','We received your payment proof for order {{order_number}}. It is awaiting verification.'),
 ('payment_proof_received','ar','استلمنا إثبات الدفع لطلبك {{order_number}} وهو قيد المراجعة.'),
 ('payment_verified','en','Your payment for order {{order_number}} is verified and your order is confirmed. Thank you!'),
 ('payment_verified','ar','تم التحقق من دفعتك للطلب {{order_number}} وتم تأكيد طلبك. شكراً لك!'),
 ('payment_rejected','en','We could not verify the payment for order {{order_number}}{{reason}}. Please send a new payment screenshot.'),
 ('payment_rejected','ar','لم نتمكن من التحقق من الدفع للطلب {{order_number}}{{reason}}. من فضلك أرسل لقطة شاشة جديدة للتحويل.'),
 ('order_preparing','en','Your order {{order_number}} is now being prepared.'),
 ('order_preparing','ar','طلبك {{order_number}} قيد التجهيز الآن.'),
 ('ready_for_delivery','en','Your order {{order_number}} is ready for delivery.'),
 ('ready_for_delivery','ar','طلبك {{order_number}} جاهز للتوصيل.'),
 ('out_for_delivery','en','Your order {{order_number}} is out for delivery.'),
 ('out_for_delivery','ar','طلبك {{order_number}} في الطريق إليك.'),
 ('delivered','en','Your order {{order_number}} was delivered. Enjoy your Melty Desserts!'),
 ('delivered','ar','تم توصيل طلبك {{order_number}}. بالهناء والشفاء!'),
 ('order_cancelled','en','Hello! We''re sorry, but unfortunately your Melty Desserts order {{order_number}} has been cancelled due to {{reason}}. We apologize for the inconvenience and appreciate your understanding.'),
 ('order_cancelled','ar','مرحباً! نأسف، تم إلغاء طلبك {{order_number}} من ميلتي ديزرتس بسبب {{reason}}. نعتذر عن الإزعاج ونقدّر تفهّمك.');

-- ===== 20261205100400_rls_policies.sql =====
-- Milestone 2.5: Row Level Security + explicit grants. Default = deny. service_role bypasses RLS (server-only key).
-- Policies call has_permission() through (select ...) so Postgres evaluates it once per statement.

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------- Public storefront data (anon + authenticated) ----------
grant select on public.categories, public.category_translations, public.products, public.product_translations,
  public.product_categories, public.product_variants, public.product_images, public.delivery_zones,
  public.business_settings, public.website_content to anon, authenticated;

create policy categories_read on public.categories for select to anon, authenticated
  using (is_active or (select public.has_permission('catalog.view')));
create policy category_tr_read on public.category_translations for select to anon, authenticated
  using (exists (select 1 from public.categories c where c.id = category_id));
create policy products_read on public.products for select to anon, authenticated
  using (status = 'ACTIVE' or (select public.has_permission('catalog.view')));
create policy product_tr_read on public.product_translations for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy product_cat_read on public.product_categories for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy product_img_read on public.product_images for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy variants_read on public.product_variants for select to anon, authenticated
  using ((is_active and exists (select 1 from public.products p where p.id = product_id)) or (select public.has_permission('catalog.view')));
create policy zones_read on public.delivery_zones for select to anon, authenticated
  using (is_active or (select public.has_permission('delivery.manage')));
create policy settings_read on public.business_settings for select to anon, authenticated
  using (is_public
    or (not is_sensitive and (select public.has_permission('settings.view')))
    or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))));
create policy content_read on public.website_content for select to anon, authenticated
  using (is_active or (select public.has_permission('content.manage')));

-- catalog writes
grant insert, update, delete on public.categories, public.category_translations, public.products, public.product_translations,
  public.product_categories, public.product_variants, public.product_images to authenticated;
do $$ declare t text; begin
  foreach t in array array['categories','category_translations','products','product_translations','product_categories','product_variants','product_images'] loop
    execute format($f$create policy %I on public.%I for all to authenticated
      using ((select public.has_permission('catalog.manage'))) with check ((select public.has_permission('catalog.manage')))$f$, t || '_write', t);
  end loop;
end $$;
grant insert, update, delete on public.delivery_zones to authenticated;
create policy zones_write on public.delivery_zones for all to authenticated
  using ((select public.has_permission('delivery.manage'))) with check ((select public.has_permission('delivery.manage')));
grant insert, update on public.website_content to authenticated;
grant delete on public.website_content to authenticated;
create policy content_write on public.website_content for all to authenticated
  using ((select public.has_permission('content.manage'))) with check ((select public.has_permission('content.manage')));
grant insert, update on public.business_settings to authenticated;
create policy settings_insert on public.business_settings for insert to authenticated
  with check ((not is_sensitive and (select public.has_permission('settings.manage'))) or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))));
create policy settings_update on public.business_settings for update to authenticated
  using ((not is_sensitive and (select public.has_permission('settings.manage'))) or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))))
  with check ((not is_sensitive and (select public.has_permission('settings.manage'))) or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))));

-- ---------- Identity / RBAC ----------
grant select on public.roles, public.permissions, public.role_permissions, public.profiles, public.user_roles to authenticated;
create policy roles_read on public.roles for select to authenticated using ((select public.is_staff()));
create policy permissions_read on public.permissions for select to authenticated using ((select public.is_staff()));
create policy role_perm_read on public.role_permissions for select to authenticated using ((select public.is_staff()));
grant insert, delete on public.role_permissions to authenticated;
create policy role_perm_write on public.role_permissions for insert to authenticated with check ((select public.is_super_admin()));
create policy role_perm_delete on public.role_permissions for delete to authenticated using ((select public.is_super_admin()));
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('staff.manage')) or (select public.has_permission('audit.view')));
grant update (full_name, phone, locale, is_active) on public.profiles to authenticated;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('staff.manage')))
  with check (id = (select auth.uid()) or (select public.has_permission('staff.manage')));
create policy user_roles_read on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('staff.manage')));
grant insert, delete on public.user_roles to authenticated;
create policy user_roles_insert on public.user_roles for insert to authenticated with check ((select public.has_permission('staff.manage')));
create policy user_roles_delete on public.user_roles for delete to authenticated using ((select public.has_permission('staff.manage')));

-- ---------- Customers / carts ----------
grant select on public.customers, public.customer_addresses, public.customer_notes to authenticated;
grant insert, update on public.customers to authenticated;
grant insert, update, delete on public.customer_addresses to authenticated;
grant insert on public.customer_notes to authenticated;
create policy customers_read on public.customers for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('customers.view')));
create policy customers_insert on public.customers for insert to authenticated with check ((select public.has_permission('customers.manage')));
create policy customers_update on public.customers for update to authenticated
  using ((select public.has_permission('customers.manage'))) with check ((select public.has_permission('customers.manage')));
create policy addr_read on public.customer_addresses for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('customers.view')));
create policy addr_write on public.customer_addresses for all to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('customers.manage')))
  with check (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('customers.manage')));
create policy cnotes_read on public.customer_notes for select to authenticated using ((select public.has_permission('customers.view')));
create policy cnotes_insert on public.customer_notes for insert to authenticated
  with check ((select public.has_permission('customers.manage')) and created_by = (select auth.uid()));

grant select, insert, update, delete on public.carts, public.cart_items to authenticated;
create policy carts_own on public.carts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy cart_items_own on public.cart_items for all to authenticated
  using (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = (select auth.uid())));

-- ---------- Inventory (read-only; changes only via adjust_stock) ----------
grant select on public.inventory, public.inventory_movements to authenticated;
create policy inventory_read on public.inventory for select to authenticated using ((select public.has_permission('inventory.view')));
create policy movements_read on public.inventory_movements for select to authenticated using ((select public.has_permission('inventory.view')));

-- ---------- Orders & payments ----------
grant select on public.orders, public.order_items, public.order_status_history, public.order_notes, public.payments,
  public.payment_proofs, public.payment_verification_logs, public.cancellation_reasons to authenticated;
create policy orders_read on public.orders for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid()))
         or (select public.has_permission('orders.view')) or (select public.has_permission('payments.view')));
grant update (status, payment_status, cancellation_reason_code, cancellation_reason, address_line, address_details) on public.orders to authenticated;
create policy orders_update on public.orders for update to authenticated
  using ((select public.has_permission('orders.update_status')) or (select public.has_permission('payments.verify'))
         or (select public.has_permission('orders.cancel')) or (select public.has_permission('payments.refund_record')))
  with check ((select public.has_permission('orders.update_status')) or (select public.has_permission('payments.verify'))
         or (select public.has_permission('orders.cancel')) or (select public.has_permission('payments.refund_record')));
create policy order_items_read on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));
create policy history_read on public.order_status_history for select to authenticated using ((select public.has_permission('orders.view')));
grant insert on public.order_notes to authenticated;
create policy onotes_read on public.order_notes for select to authenticated using ((select public.has_permission('orders.view')));
create policy onotes_insert on public.order_notes for insert to authenticated
  with check ((select public.has_permission('orders.view')) and created_by = (select auth.uid()));
grant insert on public.payments to authenticated;
create policy payments_read on public.payments for select to authenticated using ((select public.has_permission('payments.view')));
create policy payments_insert on public.payments for insert to authenticated
  with check (((select public.has_permission('payments.verify')) or (select public.has_permission('payments.refund_record'))) and recorded_by = (select auth.uid()));
grant insert on public.payment_proofs to authenticated;
grant update (status, order_id, reviewed_by, reviewed_at, rejection_reason, review_notes) on public.payment_proofs to authenticated;
create policy proofs_read on public.payment_proofs for select to authenticated using ((select public.has_permission('payments.view')));
create policy proofs_insert on public.payment_proofs for insert to authenticated
  with check ((select public.has_permission('payments.verify')) and source = 'ADMIN');
create policy proofs_update on public.payment_proofs for update to authenticated
  using ((select public.has_permission('payments.verify'))) with check ((select public.has_permission('payments.verify')));
grant insert on public.payment_verification_logs to authenticated;
create policy pvl_read on public.payment_verification_logs for select to authenticated using ((select public.has_permission('payments.view')));
create policy pvl_insert on public.payment_verification_logs for insert to authenticated
  with check ((select public.has_permission('payments.verify')) and performed_by = (select auth.uid()));
grant insert, update, delete on public.cancellation_reasons to authenticated;
create policy reasons_read on public.cancellation_reasons for select to authenticated using ((select public.is_staff()));
create policy reasons_write on public.cancellation_reasons for all to authenticated
  using ((select public.has_permission('settings.manage'))) with check ((select public.has_permission('settings.manage')));
-- order_access_tokens, whatsapp_webhook_events: RLS on, no policy, no grant => service role only.

-- ---------- Loyalty ----------
grant select on public.loyalty_accounts, public.loyalty_transactions to authenticated;
create policy loyalty_acc_read on public.loyalty_accounts for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('loyalty.view')));
create policy loyalty_tx_read on public.loyalty_transactions for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('loyalty.view')));

-- ---------- WhatsApp / notifications ----------
grant select on public.whatsapp_conversations, public.whatsapp_messages, public.message_templates, public.notifications to authenticated;
grant update (bot_paused, assigned_to) on public.whatsapp_conversations to authenticated;
create policy wa_conv_read on public.whatsapp_conversations for select to authenticated using ((select public.has_permission('whatsapp.view')));
create policy wa_conv_update on public.whatsapp_conversations for update to authenticated
  using ((select public.has_permission('whatsapp.reply'))) with check ((select public.has_permission('whatsapp.reply')));
create policy wa_msg_read on public.whatsapp_messages for select to authenticated using ((select public.has_permission('whatsapp.view')));
grant insert, update, delete on public.message_templates to authenticated;
create policy templates_read on public.message_templates for select to authenticated
  using ((select public.has_permission('whatsapp.view')) or (select public.has_permission('notifications.manage')));
create policy templates_write on public.message_templates for all to authenticated
  using ((select public.has_permission('notifications.manage')) or (select public.has_permission('whatsapp.manage')))
  with check ((select public.has_permission('notifications.manage')) or (select public.has_permission('whatsapp.manage')));
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('orders.view')));

-- ---------- Storage governance ----------
grant select on public.storage_file_records, public.storage_retention_rules, public.storage_deletion_logs, public.cleanup_runs to authenticated;
grant update (exclude_from_cleanup) on public.storage_file_records to authenticated;
grant update (enabled, retention_days, updated_by) on public.storage_retention_rules to authenticated;
create policy files_read on public.storage_file_records for select to authenticated using ((select public.has_permission('storage.view')));
create policy files_update on public.storage_file_records for update to authenticated
  using ((select public.has_permission('storage.configure'))) with check ((select public.has_permission('storage.configure')));
create policy retention_read on public.storage_retention_rules for select to authenticated using ((select public.has_permission('storage.view')));
create policy retention_update on public.storage_retention_rules for update to authenticated
  using ((select public.has_permission('storage.configure'))) with check ((select public.has_permission('storage.configure')));
create policy deletions_read on public.storage_deletion_logs for select to authenticated using ((select public.has_permission('storage.view')));
create policy runs_read on public.cleanup_runs for select to authenticated using ((select public.has_permission('storage.view')));

-- ---------- Audit ----------
grant select on public.audit_logs to authenticated;
create policy audit_read on public.audit_logs for select to authenticated using ((select public.has_permission('audit.view')));

-- ---------- Function privileges (explicit; do not rely on default privileges) ----------
-- PostgreSQL grants EXECUTE to PUBLIC by default. Revoke it everywhere, then grant back only what is needed.
-- Trigger functions need no EXECUTE grant (checked at CREATE TRIGGER time, not when the trigger fires).
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;
-- anon/authenticated evaluate RLS policies that call has_permission(); it returns false for anon.
grant execute on function public.has_permission(text) to anon, authenticated, service_role;
grant execute on function public.is_staff(), public.is_super_admin(), public.my_permissions(), public.is_trusted_context() to authenticated, service_role;
grant execute on function public.adjust_stock(uuid, int, text, text, uuid) to authenticated, service_role;

-- ===== 20261205100500_storage_buckets.sql =====
-- Milestone 2.6: Storage buckets and policies (Supabase Storage only; no binary data in Postgres).
-- Limits: product/brand images 25 MB, payment proofs and customer uploads 10 MB. Images are stored exactly as uploaded.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('product-images',   'product-images',   true,  26214400, array['image/jpeg','image/png','image/webp','image/avif']),
 ('brand-assets',     'brand-assets',     true,  26214400, array['image/jpeg','image/png','image/webp','image/avif']),
 ('payment-proofs',   'payment-proofs',   false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif']),
 ('customer-uploads', 'customer-uploads', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Staff catalog/brand uploads (browser upload with the staff user's own session).
create policy "staff upload product images" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (select public.has_permission('catalog.manage')));
create policy "staff update product images" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and (select public.has_permission('catalog.manage')));
create policy "staff delete product images" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (select public.has_permission('catalog.manage')));
create policy "staff upload brand assets" on storage.objects for insert to authenticated
  with check (bucket_id = 'brand-assets' and (select public.has_permission('content.manage')));
create policy "staff delete brand assets" on storage.objects for delete to authenticated
  using (bucket_id = 'brand-assets' and (select public.has_permission('content.manage')));

-- Private buckets: staff may read (to mint signed URLs). Customers/anon have no policy => no access.
-- Customer/WhatsApp uploads and ALL deletions of private files go through server code (service role)
-- that validates the file, checks permission, and writes storage_file_records / storage_deletion_logs.
create policy "payment reviewers read proofs" on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and (select public.has_permission('payments.view')));
create policy "storage admins read private files" on storage.objects for select to authenticated
  using (bucket_id in ('customer-uploads','payment-proofs') and (select public.has_permission('storage.view')));

-- ===== 20261205110000_storefront_support.sql =====
-- Milestone 3: storefront support.
-- 1) Public availability check that never exposes exact stock or hidden products.
-- 2) Default (editable) website content for the homepage/about/footer. Real text is edited from the admin in Milestone 7.

create function public.variant_stock_status(p_variant_ids uuid[])
returns table (variant_id uuid, in_stock boolean, low_stock boolean, max_qty int)
language sql stable security definer set search_path = '' as $$
  select v.id,
         i.quantity > 0,
         i.quantity > 0 and i.quantity <= i.low_stock_threshold,
         least(i.quantity, 20)                      -- never reveals more than 20 units
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.status = 'ACTIVE'
  join public.inventory i on i.variant_id = v.id
  where v.id = any (p_variant_ids) and v.is_active
    and cardinality(p_variant_ids) <= 100            -- bounded work per call
$$;
revoke all on function public.variant_stock_status(uuid[]) from public, anon, authenticated;
grant execute on function public.variant_stock_status(uuid[]) to anon, authenticated, service_role;

insert into public.website_content (key, content, is_active, display_order) values
 ('home.hero', '{
    "en": {"eyebrow": "Premium chocolate & desserts", "title": "Chocolate made to melt hearts", "subtitle": "Beautifully crafted chocolates and gift boxes for every moment worth sweetening.", "cta": "Shop the collection"},
    "ar": {"eyebrow": "شوكولاتة وحلويات فاخرة", "title": "شوكولاتة تذوب فيها القلوب", "subtitle": "شوكولاتة وبوكسات هدايا متقنة الصنع لكل لحظة تستحق أن تُحلّى.", "cta": "تسوّق المجموعة"}
  }', true, 10),
 ('home.brand_intro', '{
    "en": {"title": "Welcome to Melty Desserts", "body": "Melty Desserts is a chocolate and dessert brand built around one idea: every bite should feel like a small celebration. From molded and filled chocolates to gift boxes, each piece is designed to look as good as it tastes."},
    "ar": {"title": "أهلاً بك في ميلتي ديزرتس", "body": "ميلتي ديزرتس علامة للشوكولاتة والحلويات قائمة على فكرة واحدة: كل قضمة لازم تكون احتفال صغير. من الشوكولاتة المصبوبة والمحشوة إلى بوكسات الهدايا، كل قطعة مصممة لتبدو رائعة كما مذاقها."}
  }', true, 20),
 ('home.why_choose_us', '{
    "en": {"title": "Why choose Melty Desserts", "items": [
      {"title": "Made to impress", "body": "Elegant presentation that makes every box a gift."},
      {"title": "Variety for every taste", "body": "Molded, filled, nut-covered and assorted collections."},
      {"title": "Easy ordering", "body": "Order on the website or on WhatsApp, and follow your order every step."},
      {"title": "Pay your way", "body": "Cash on delivery or InstaPay."}]},
    "ar": {"title": "لماذا ميلتي ديزرتس", "items": [
      {"title": "تقديم يبهر", "body": "تغليف أنيق يجعل كل بوكس هدية."},
      {"title": "تنوع لكل الأذواق", "body": "شوكولاتة مصبوبة ومحشوة ومكسرات مغطاة وتشكيلات متنوعة."},
      {"title": "طلب سهل", "body": "اطلب من الموقع أو واتساب وتابع طلبك خطوة بخطوة."},
      {"title": "ادفع كما تحب", "body": "الدفع عند الاستلام أو إنستاباي."}]}
  }', true, 30),
 ('home.offers_banner', '{
    "en": {"title": "Special offers", "body": "", "cta": "See offers"},
    "ar": {"title": "عروض خاصة", "body": "", "cta": "شاهد العروض"}
  }', false, 40),
 ('home.testimonials', '{"items": []}', false, 50),
 ('site.about', '{
    "en": {"title": "About Melty Desserts", "body": "Melty Desserts is a premium chocolate and dessert brand. We create molded and filled chocolates, chocolate-covered nuts, gift boxes and seasonal collections, presented with care so every order feels special."},
    "ar": {"title": "عن ميلتي ديزرتس", "body": "ميلتي ديزرتس علامة فاخرة للشوكولاتة والحلويات. نصنع شوكولاتة مصبوبة ومحشوة ومكسرات مغطاة بالشوكولاتة وبوكسات هدايا ومجموعات موسمية، ونقدمها بعناية لتبدو كل طلبية مميزة."}
  }', true, 60),
 ('site.footer', '{
    "en": {"about": "Premium chocolates and desserts, made to melt."},
    "ar": {"about": "شوكولاتة وحلويات فاخرة تذوب في فمك."}
  }', true, 70)
on conflict (key) do nothing;

-- ===== 20261205120000_content_refresh.sql =====
-- Brand copy refresh: Melty Desserts is a general dessert brand (chocolate, cookies, cookie pops, candy, dried fruits, gift boxes), not chocolate only.
-- The homepage now shows only the hero and offers; the old "brand intro" and "why choose us" blocks are retired (kept in the table, inactive).
update public.website_content set content = '{
    "en": {"eyebrow": "Melty Desserts", "title": "The Art of Fine Desserts", "subtitle": "Chocolates, cookies, candies and dried fruits, handcrafted and presented to make every moment feel special.", "cta": "Explore the collection"},
    "ar": {"eyebrow": "ميلتي ديزرتس", "title": "فنّ الحلويات الراقية", "subtitle": "شوكولاتة وكوكيز وكاندي وفواكه مجففة، تُصنع بإتقان وتُقدَّم بأناقة لتمنح كل لحظة طابعاً مميزاً.", "cta": "اكتشف المجموعة"}
  }' where key = 'home.hero';
update public.website_content set is_active = false where key in ('home.brand_intro', 'home.why_choose_us');
update public.website_content set content = '{
    "en": {"title": "About Melty Desserts", "body": "Melty Desserts is a premium dessert house. We create chocolates, cookies, cookie pops, candies, dried fruits and gift boxes, handcrafted and presented with care so every order feels special."},
    "ar": {"title": "عن ميلتي ديزرتس", "body": "ميلتي ديزرتس دار حلويات فاخرة. نصنع الشوكولاتة والكوكيز والكوكيز بوبس والكاندي والفواكه المجففة وبوكسات الهدايا، بصنعة متقنة وتقديم أنيق ليبدو كل طلب مميزاً."}
  }' where key = 'site.about';
update public.website_content set content = '{
    "en": {"about": "Fine desserts, handcrafted."},
    "ar": {"about": "حلويات راقية بصنعة متقنة."}
  }' where key = 'site.footer';

-- ===== 20261205130000_content_refresh_2.sql =====
-- Copy refinement: new hero headline/subtitle, cookie pops only (no plain cookies), no hero eyebrow.
update public.website_content set content = '{
    "en": {"eyebrow": "", "title": "Where Every Bite Melts into Elegance", "subtitle": "Chocolates, cookie pops, candy and dried fruits, crafted with care and wrapped in style for every occasion.", "cta": "Explore the collection"},
    "ar": {"eyebrow": "", "title": "حيث تذوب الأناقة في كل قضمة", "subtitle": "شوكولاتة وكوكيز بوبس وكاندي وفواكه مجففة، مصنوعة بعناية ومغلّفة بأناقة تناسب كل مناسبة.", "cta": "اكتشف المجموعة"}
  }' where key = 'home.hero';
update public.website_content set content = '{
    "en": {"title": "About Melty Desserts", "body": "Melty Desserts is a premium dessert house. We create chocolates, cookie pops, candy, dried fruits and gift boxes, crafted with care and presented beautifully so every order feels special."},
    "ar": {"title": "عن ميلتي ديزرتس", "body": "ميلتي ديزرتس دار حلويات فاخرة. نصنع الشوكولاتة والكوكيز بوبس والكاندي والفواكه المجففة وبوكسات الهدايا، بعناية وتقديم أنيق ليبدو كل طلب مميزاً."}
  }' where key = 'site.about';

-- ===== 20261205140000_hero_slider_setting.sql =====
-- Homepage hero product slider settings (edited from the admin dashboard in a later milestone).
-- mode: 'featured' = products flagged "featured" (falls back to best sellers, then newest); 'manual' = the exact product_ids, in order.
-- interval_seconds: time each product stays on screen (clamped to 3-10 by the site).
insert into public.website_content (key, content, is_active, display_order) values
 ('home.hero_slider', '{"mode": "featured", "product_ids": [], "interval_seconds": 4}', true, 15)
on conflict (key) do nothing;

-- ===== 20261205150000_hero_headline_fix.sql =====
-- Arabic hero headline: "قطعة" (piece) instead of "قضمة" (bite).
update public.website_content
set content = jsonb_set(content, '{ar,title}', '"حيث تذوب الأناقة في كل قطعة"')
where key = 'home.hero';

-- ===== 20261206100000_checkout_orders.sql =====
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

-- ===== 20261206110000_order_adjustments.sql =====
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

-- ===== 20261206120000_distance_delivery.sql =====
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

-- ===== 20261207100000_product_costs.sql =====
-- Milestone 5: product costs (for profit reporting in the finance milestone) + finance permissions.
-- Costs live in their OWN tables, never on product_variants: variants are readable by anonymous visitors (RLS is per row, not per column),
-- so a cost column there would leak the shop's margins. These tables are only visible with finance.view.

insert into public.permissions (key, description) values
 ('finance.view', 'View product costs, profit and expenses'),
 ('finance.manage', 'Edit product costs and record expenses');

insert into public.role_permissions (role_id, permission_key)
select r.id, x.k from public.roles r join (values
 ('admin','finance.view'),('admin','finance.manage'),('finance','finance.view')
) as x(rk, k) on x.rk = r.key;

create table public.variant_costs (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  cost numeric(10,2) not null check (cost >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
-- The unit cost at the moment of sale, copied onto every order line, so later cost edits never rewrite past profit.
create table public.order_item_costs (
  order_item_id uuid primary key references public.order_items(id) on delete restrict,
  unit_cost numeric(10,2) not null check (unit_cost >= 0)
);

alter table public.variant_costs enable row level security;
alter table public.order_item_costs enable row level security;
grant select, insert, update, delete on public.variant_costs to authenticated;
grant select on public.order_item_costs to authenticated;
create policy variant_costs_read on public.variant_costs for select to authenticated using ((select public.has_permission('finance.view')));
create policy variant_costs_write on public.variant_costs for all to authenticated
  using ((select public.has_permission('finance.manage'))) with check ((select public.has_permission('finance.manage')));
create policy order_item_costs_read on public.order_item_costs for select to authenticated using ((select public.has_permission('finance.view')));

create trigger variant_costs_updated before update on public.variant_costs for each row execute function public.set_updated_at();

-- Every new order line records the cost known at that moment (nothing is recorded if no cost has been entered yet).
create function public.snapshot_item_cost() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.order_item_costs (order_item_id, unit_cost)
  select new.id, c.cost from public.variant_costs c where c.variant_id = new.variant_id
  on conflict do nothing;
  return new;
end $$;
create trigger order_items_cost_snapshot after insert on public.order_items for each row execute function public.snapshot_item_cost();

-- The first time a cost is entered for a size, fill in past order lines that had none (so profit works for earlier orders too).
create function public.backfill_item_costs() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.order_item_costs (order_item_id, unit_cost)
  select oi.id, new.cost from public.order_items oi
  where oi.variant_id = new.variant_id and not exists (select 1 from public.order_item_costs x where x.order_item_id = oi.id);
  return new;
end $$;
create trigger variant_costs_backfill after insert on public.variant_costs for each row execute function public.backfill_item_costs();

revoke all on function public.snapshot_item_cost(), public.backfill_item_costs() from public, anon, authenticated;

-- ===== 20261207100100_stock_threshold.sql =====
-- Milestone 5: low-stock warning level, editable by people who can manage stock.
-- Inventory rows have no direct write grants (stock changes only through adjust_stock), so this narrow function is the only way.
create function public.set_low_stock_threshold(p_variant uuid, p_threshold int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_trusted_context() or public.has_permission('inventory.manage')) then
    raise exception 'not allowed to change the stock warning level' using errcode = '42501';
  end if;
  if p_threshold is null or p_threshold < 0 or p_threshold > 100000 then raise exception 'invalid threshold' using errcode = '23514'; end if;
  update public.inventory set low_stock_threshold = p_threshold, updated_at = now() where variant_id = p_variant;
  if not found then raise exception 'unknown variant'; end if;
end $$;
revoke all on function public.set_low_stock_threshold(uuid, int) from public, anon;
grant execute on function public.set_low_stock_threshold(uuid, int) to authenticated, service_role;

-- ===== 20261208100000_offers_bundles_expenses_reports.sql =====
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

-- ===== 20261209100000_whatsapp.sql =====
-- Milestone 6: WhatsApp Business Cloud API. Queue claiming with retries/backoff, human hand-off flag, bot message templates.
-- Customer notifications are WhatsApp messages queued by triggers (Milestone 4); this adds the worker side.

alter table public.notifications drop constraint notifications_status_check;
alter table public.notifications add constraint notifications_status_check check (status in ('PENDING','SENDING','SENT','FAILED','SKIPPED'));
alter table public.notifications add column next_attempt_at timestamptz;     -- retry back-off; null = due now
alter table public.notifications add column claimed_at timestamptz;          -- lease start while a worker is sending
drop index public.notifications_pending_idx;
create index notifications_due_idx on public.notifications(created_at) where status in ('PENDING','FAILED','SENDING');

alter table public.whatsapp_conversations add column needs_human boolean not null default false;   -- customer asked for a person
grant update (needs_human) on public.whatsapp_conversations to authenticated;
create index whatsapp_conv_recent_idx on public.whatsapp_conversations(last_message_at desc nulls last);
create index whatsapp_messages_status_idx on public.whatsapp_messages(wa_message_id) where wa_message_id is not null;

-- ---------------------------------------------------------------------------------------------------------------------
-- claim_notifications: a worker takes up to p_limit due WhatsApp notifications. FOR UPDATE SKIP LOCKED means two workers
-- (cron + the order that just happened) never take the same row. A row stuck in SENDING for 5 minutes (crashed worker) is
-- taken again. Rows older than 48 hours are skipped instead of sent: nobody wants "your order is being prepared" two days later.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.claim_notifications(p_limit int default 20) returns setof public.notifications
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notifications set status = 'SKIPPED', last_error = 'stale: older than 48 hours'
   where channel = 'WHATSAPP' and status in ('PENDING','FAILED','SENDING') and created_at < now() - interval '48 hours';
  return query
  with c as (
    select id from public.notifications
     where channel = 'WHATSAPP' and attempts < 5 and (
       (status in ('PENDING','FAILED') and coalesce(next_attempt_at, created_at) <= now())
       or (status = 'SENDING' and claimed_at < now() - interval '5 minutes'))
     order by created_at limit greatest(1, least(coalesce(p_limit, 20), 50)) for update skip locked)
  update public.notifications n set status = 'SENDING', claimed_at = now(), attempts = n.attempts + 1
    from c where n.id = c.id returning n.*;
end $$;
revoke all on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;

-- Messages the automation sends by itself (editable by staff in Admin > WhatsApp > Message texts).
insert into public.message_templates (key, locale, body) values
 ('bot_menu', 'en', 'Hello {name}! I''m the Melty Desserts assistant. Reply 1 to check your latest order, 2 to talk to our team. To pay by InstaPay, send the transfer screenshot here.'),
 ('bot_menu', 'ar', 'أهلاً {name}! أنا مساعد ميلتي ديزرتس. ابعت 1 لمعرفة حالة آخر طلب، أو 2 للتحدث مع فريقنا. ولو بتدفع بإنستاباي ابعت صورة التحويل هنا.'),
 ('bot_status', 'en', 'Order {order_number}: {status}.'),
 ('bot_status', 'ar', 'طلب {order_number}: {status}.'),
 ('bot_no_order', 'en', 'I could not find an order for this number yet. Please place your order on our website, or reply 2 to talk to our team.'),
 ('bot_no_order', 'ar', 'مش لاقي طلب على الرقم ده لسه. اطلب من موقعنا، أو ابعت 2 للتحدث مع فريقنا.'),
 ('bot_handoff', 'en', 'Thank you! One of our team will reply to you here very soon.'),
 ('bot_handoff', 'ar', 'شكراً لك! حد من فريقنا هيرد عليك هنا في أقرب وقت.'),
 ('bot_proof_ok', 'en', 'We received your transfer screenshot for order {order_number}. We will confirm it shortly.'),
 ('bot_proof_ok', 'ar', 'استلمنا صورة التحويل لطلب {order_number}. هنأكدها في أقرب وقت.'),
 ('bot_proof_nomatch', 'en', 'We received your image, but could not match it to an order waiting for payment. Our team will check it and reply to you.'),
 ('bot_proof_nomatch', 'ar', 'استلمنا الصورة، بس مقدرناش نربطها بطلب مستني الدفع. فريقنا هيراجعها ويرد عليك.'),
 ('bot_media_unsupported', 'en', 'Sorry, I can only read text and images here. Reply 2 to talk to our team.'),
 ('bot_media_unsupported', 'ar', 'آسفين، بقدر أقرأ النصوص والصور بس. ابعت 2 للتحدث مع فريقنا.')
on conflict (key, locale) do nothing;

-- Which messages were sent by the automation (and which text), so it never repeats itself and staff can tell bot from human.
alter table public.whatsapp_messages add column automated boolean not null default false;
alter table public.whatsapp_messages add column template_key text;
create index whatsapp_messages_bot_idx on public.whatsapp_messages(conversation_id, template_key, created_at desc) where automated;

-- ===== 20261210100000_loyalty_reports.sql =====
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

-- ===== 20261211100000_analytics_storage.sql =====
-- Milestone 8: customer analytics, storage & data management.
-- Files are listed from storage.objects (what really exists); they are only ever DELETED through the Storage API by the
-- server, which then records the deletion here. Orders, payments, proof records and audit history are never removed.

create table public.upload_failures (
  id uuid primary key default gen_random_uuid(),
  bucket text not null check (length(bucket) <= 60),
  source text not null check (length(source) <= 30),
  message text not null check (length(message) <= 300),
  size_bytes bigint,
  created_at timestamptz not null default now()
);
create table public.usage_snapshots (
  day date primary key,
  database_bytes bigint not null,
  storage_bytes bigint not null,
  files int not null
);
alter table public.upload_failures enable row level security;
alter table public.usage_snapshots enable row level security;
revoke all on public.upload_failures, public.usage_snapshots from public, anon, authenticated;
grant select on public.upload_failures, public.usage_snapshots to authenticated;
grant select, insert, delete on public.upload_failures to service_role;
grant select, insert, update on public.usage_snapshots to service_role;
create policy upload_failures_read on public.upload_failures for select to authenticated using ((select public.has_permission('storage.view')));
create policy usage_read on public.usage_snapshots for select to authenticated using ((select public.has_permission('storage.view')));

insert into public.business_settings (key, value, is_public, is_sensitive, description) values
 ('segments', '{"new_days":30,"frequent_orders":3,"frequent_days":90,"high_spend":2000,"vip_orders":5,"vip_spend":3000,"at_risk_days":45,"inactive_days":90}', false, false, 'Customer segmentation rules')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------------------------------
-- Every stored file with what it is attached to and whether it must be kept.
-- keep_reason is set for payment evidence that is not settled yet; such files can never be deleted from the app.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.storage_files_all() returns table (
  bucket text, path text, category text, size_bytes bigint, mime text, created_at timestamptz,
  used_by text, order_id uuid, order_number text, keep_reason text, excluded boolean, settled_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id,
         o.name,
         case o.bucket_id when 'product-images' then 'product_image' when 'payment-proofs' then 'payment_proof'
                          when 'customer-uploads' then 'customer_upload' when 'brand-assets' then 'brand_asset' else 'other' end,
         coalesce((o.metadata ->> 'size')::bigint, 0),
         o.metadata ->> 'mimetype',
         o.created_at,
         case when pi.id is not null then case when pr.status = 'ARCHIVED' then 'archived_product' else 'product' end
              when cat.id is not null then 'category'
              when pp.id is not null then 'payment'
              when wm.id is not null then 'chat' end,
         ord.id,
         ord.order_number,
         case
           when pp.id is not null and pp.status = 'SUBMITTED' then 'under_review'
           when pp.id is not null and ord.payment_status = 'REFUND_REVIEW' then 'refund_review'
           when pp.id is not null and ord.status in ('AWAITING_PAYMENT', 'AWAITING_PAYMENT_VERIFICATION') then 'awaiting_payment'
           when pp.id is not null and ord.payment_status = 'REJECTED' and ord.status <> 'CANCELLED' then 'awaiting_resubmission'
           when conv.needs_human then 'open_conversation'
         end,
         coalesce(r.exclude_from_cleanup, false),
         coalesce(pp.reviewed_at, o.created_at)
    from storage.objects o
    left join lateral (select x.id, x.product_id from public.product_images x where o.bucket_id = 'product-images' and x.storage_path = o.name limit 1) pi on true
    left join public.products pr on pr.id = pi.product_id
    left join lateral (select x.id from public.categories x where o.bucket_id = 'product-images' and x.image_path = o.name limit 1) cat on true
    left join lateral (select x.id, x.status, x.order_id, x.reviewed_at from public.payment_proofs x
                        where x.storage_bucket = o.bucket_id and x.storage_path = o.name limit 1) pp on true
    left join lateral (select x.id, x.order_id, x.conversation_id from public.whatsapp_messages x
                        where x.storage_bucket = o.bucket_id and x.storage_path = o.name limit 1) wm on true
    left join public.whatsapp_conversations conv on conv.id = wm.conversation_id
    left join public.orders ord on ord.id = coalesce(pp.order_id, wm.order_id)
    left join public.storage_file_records r on r.bucket = o.bucket_id and r.path = o.name
$$;
revoke all on function public.storage_files_all() from public, anon, authenticated;
grant execute on function public.storage_files_all() to service_role;

-- Files whose retention period has passed. p_preview also lists categories whose rule is still switched off.
create function public.retention_candidates(p_preview boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_trusted_context() or public.has_permission('storage.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by x.created_at) from (
      select f.bucket, f.path, f.category, f.size_bytes, f.created_at, f.order_number, r.retention_days, r.enabled
        from public.storage_files_all() f
        join public.storage_retention_rules r on r.category = f.category
       where (r.enabled or p_preview)
         and f.keep_reason is null and not f.excluded
         and f.settled_at < now() - make_interval(days => r.retention_days)
       order by f.created_at limit 500) x), '[]'::jsonb);
end $$;
revoke all on function public.retention_candidates(boolean) from public, anon;
grant execute on function public.retention_candidates(boolean) to authenticated, service_role;

-- Staff list/search of stored files.
create function public.storage_browse(p_category text, p_search text, p_from date, p_to date, p_sort text, p_offset int, p_limit int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not (public.is_trusted_context() or public.has_permission('storage.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  with f as (
    select * from public.storage_files_all() f
     where (coalesce(p_category, '') = '' or f.category = p_category)
       and (coalesce(p_search, '') = '' or position(lower(p_search) in lower(f.path || ' ' || coalesce(f.order_number, ''))) > 0)
       and (p_from is null or f.created_at >= p_from)
       and (p_to is null or f.created_at < p_to + 1)),
  page as (
    select * from f
     order by case when p_sort = 'size' then f.size_bytes end desc nulls last,
              case when p_sort = 'old' then f.created_at end asc nulls last,
              f.created_at desc
     offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 40), 1), 200))
  select jsonb_build_object('total', (select count(*) from f), 'bytes', (select coalesce(sum(size_bytes), 0) from f),
                            'files', coalesce((select jsonb_agg(to_jsonb(page)) from page), '[]'::jsonb)) into r;
  return r;
end $$;
revoke all on function public.storage_browse(text, text, date, date, text, int, int) from public, anon;
grant execute on function public.storage_browse(text, text, date, date, text, int, int) to authenticated, service_role;

create function public.storage_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not (public.is_trusted_context() or public.has_permission('storage.view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'categories', coalesce((select jsonb_agg(x order by x.bytes desc) from (
        select category, count(*) as files, sum(size_bytes) as bytes from public.storage_files_all() group by category) x), '[]'::jsonb),
    'tables', coalesce((select jsonb_agg(x) from (
        select c.relname as name, pg_total_relation_size(c.oid) as bytes, greatest(c.reltuples, 0)::bigint as approx_rows
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' order by pg_total_relation_size(c.oid) desc limit 8) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated, service_role;

-- Called by the server AFTER the Storage API confirmed the object is gone. Keeps every business record.
create function public.record_file_deletions(p_files jsonb, p_method text, p_reason text, p_run uuid, p_actor uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_bucket text; v_path text; n int := 0; v_order uuid; v_product uuid;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    v_bucket := f ->> 'bucket'; v_path := f ->> 'path';
    v_order := (select order_id from public.payment_proofs where storage_bucket = v_bucket and storage_path = v_path limit 1);
    update public.payment_proofs set storage_path = null, file_deleted_at = now() where storage_bucket = v_bucket and storage_path = v_path;
    update public.whatsapp_messages set storage_path = null, storage_bucket = null where storage_bucket = v_bucket and storage_path = v_path;
    if v_bucket = 'product-images' then
      with gone as (delete from public.product_images where storage_path = v_path returning product_id, is_primary)
      select product_id into v_product from gone where is_primary limit 1;
      if v_product is not null then          -- the product keeps a main photo if it has another one
        update public.product_images set is_primary = true
         where id = (select id from public.product_images where product_id = v_product order by display_order, created_at limit 1);
      end if;
      update public.categories set image_path = null where image_path = v_path;
    end if;
    update public.storage_file_records set deleted_at = now() where bucket = v_bucket and path = v_path;
    insert into public.storage_deletion_logs (bucket, path, category, size_bytes, order_id, method, reason, deleted_by, run_id)
    values (v_bucket, v_path, f ->> 'category', (f ->> 'size_bytes')::bigint, v_order, p_method, left(p_reason, 300),
            (select id from public.profiles where id = p_actor), p_run);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.record_file_deletions(jsonb, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_file_deletions(jsonb, text, text, uuid, uuid) to service_role;

create function public.set_file_exclusion(p_bucket text, p_path text, p_excluded boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_permission('storage.configure') then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.storage_file_records (bucket, path, category, size_bytes, mime_type, exclude_from_cleanup)
  select f.bucket, f.path, f.category, f.size_bytes, f.mime, p_excluded from public.storage_files_all() f where f.bucket = p_bucket and f.path = p_path
  on conflict (bucket, path) do update set exclude_from_cleanup = excluded.exclude_from_cleanup;
  if not found then raise exception 'NOT_FOUND' using errcode = '22023'; end if;
end $$;
revoke all on function public.set_file_exclusion(text, text, boolean) from public, anon;
grant execute on function public.set_file_exclusion(text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Database cleanup: only temporary / operational rows. Financial, order, verification, stock, loyalty and audit data are
-- not listed here and cannot be removed by this function. p_execute = false only counts.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.database_cleanup(p_execute boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_events int; v_notes int; v_fail int; v_carts int; v_run uuid;
begin
  if not public.has_permission('database.cleanup') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not p_execute then
    select count(*) into v_events from public.whatsapp_webhook_events where processed_at is not null and received_at < now() - interval '30 days';
    select count(*) into v_notes from public.notifications n left join public.orders o on o.id = n.order_id
      where n.status in ('SENT', 'SKIPPED') and n.created_at < now() - interval '90 days' and (o.id is null or o.status in ('DELIVERED', 'CANCELLED'));
    select count(*) into v_fail from public.upload_failures where created_at < now() - interval '90 days';
    select count(*) into v_carts from public.carts where updated_at < now() - interval '60 days';
  else
    delete from public.whatsapp_webhook_events where processed_at is not null and received_at < now() - interval '30 days';
    get diagnostics v_events = row_count;
    delete from public.notifications n where n.status in ('SENT', 'SKIPPED') and n.created_at < now() - interval '90 days'
      and not exists (select 1 from public.orders o where o.id = n.order_id and o.status not in ('DELIVERED', 'CANCELLED'));
    get diagnostics v_notes = row_count;
    delete from public.upload_failures where created_at < now() - interval '90 days';
    get diagnostics v_fail = row_count;
    delete from public.carts where updated_at < now() - interval '60 days';
    get diagnostics v_carts = row_count;
    insert into public.cleanup_runs (kind, trigger_source, status, finished_at, triggered_by, rows_affected, details)
    values ('DATABASE', 'MANUAL', 'SUCCEEDED', now(), (select id from public.profiles where id = auth.uid()), v_events + v_notes + v_fail + v_carts,
            jsonb_build_object('webhook_events', v_events, 'notifications', v_notes, 'upload_failures', v_fail, 'carts', v_carts))
    returning id into v_run;
    insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, new_data)
    values (auth.uid(), auth.role(), 'INSERT', 'cleanup_runs', v_run::text, jsonb_build_object('rows', v_events + v_notes + v_fail + v_carts));
  end if;
  return jsonb_build_object('webhook_events', v_events, 'notifications', v_notes, 'upload_failures', v_fail, 'carts', v_carts);
end $$;
revoke all on function public.database_cleanup(boolean) from public, anon;
grant execute on function public.database_cleanup(boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Customer analytics. "Sales" = confirmed or further and not refunded (same definition as the business reports).
-- Lifetime value = money from products after all discounts, over every sale so far (no delivery fees, no forecasting).
-- ---------------------------------------------------------------------------------------------------------------------
create function public.customer_stats(p_customer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('analytics.view') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x) from (
      select c.id, c.full_name as name, c.phone,
             count(o.id) as orders,
             sum(o.total) as spent,
             sum(o.subtotal - o.discount - o.loyalty_discount) as lifetime_value,
             min(o.created_at) as first_order,
             max(o.created_at) as last_order,
             count(o.id) filter (where o.created_at >= now() - make_interval(days => coalesce(
                 (select (value ->> 'frequent_days')::int from public.business_settings where key = 'segments'), 90))) as recent_orders
        from public.customers c
        join public.orders o on o.customer_id = c.id and public.is_sale(o)
       where p_customer is null or c.id = p_customer
       group by c.id
       order by sum(o.total) desc
       limit 5000) x), '[]'::jsonb);
end $$;
revoke all on function public.customer_stats(uuid) from public, anon;
grant execute on function public.customer_stats(uuid) to authenticated;

create function public.purchase_timing(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.has_permission('analytics.view') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid range' using errcode = '22023'; end if;
  with s as (
    select o.created_at at time zone 'Africa/Cairo' as at, o.total from public.orders o
     where public.is_sale(o) and (o.created_at at time zone 'Africa/Cairo')::date between p_from and p_to)
  select jsonb_build_object(
    'orders', (select count(*) from s),
    'weekdays', coalesce((select jsonb_agg(x order by x.day) from (select extract(dow from at)::int as day, count(*) as orders from s group by 1) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(x order by x.hour) from (select extract(hour from at)::int as hour, count(*) as orders from s group by 1) x), '[]'::jsonb),
    'months', coalesce((select jsonb_agg(x order by x.month) from (
        select to_char(o.created_at at time zone 'Africa/Cairo', 'YYYY-MM') as month, count(*) as orders, sum(o.total) as total
          from public.orders o where public.is_sale(o) and o.created_at > now() - interval '24 months' group by 1) x), '[]'::jsonb),
    'history_days', coalesce((select (current_date - min((o.created_at at time zone 'Africa/Cairo')::date)) from public.orders o where public.is_sale(o)), 0)
  ) into r;
  return r;
end $$;
revoke all on function public.purchase_timing(date, date) from public, anon;
grant execute on function public.purchase_timing(date, date) to authenticated;

-- ===== 20261212100000_rate_limits.sql =====
-- Milestone 9: a small per-visitor limit for actions anyone can call (ordering, sign-in, password reset, order tracking).
-- Only a keyed hash of the address is stored, and rows disappear after a day.
create table public.rate_hits (
  action text not null check (length(action) <= 40),
  key text not null check (length(key) <= 80),
  created_at timestamptz not null default now()
);
create index rate_hits_idx on public.rate_hits (action, key, created_at);
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from public, anon, authenticated;

create function public.take_rate_slot(p_action text, p_key text, p_max int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_action || p_key));       -- parallel requests cannot slip past the count
  delete from public.rate_hits where created_at < now() - interval '1 day';
  select count(*) into n from public.rate_hits
   where action = p_action and key = p_key and created_at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then return false; end if;
  insert into public.rate_hits (action, key) values (p_action, p_key);
  return true;
end $$;
revoke all on function public.take_rate_slot(text, text, int, int) from public, anon, authenticated;
grant execute on function public.take_rate_slot(text, text, int, int) to service_role;

-- ===== 20261213100000_staff_orders.sql =====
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

-- ===== 20261214100000_menu_catalog.sql =====
-- Real menu: editable attributes (chocolate type, filling, nut, shape), a "New" tag, and products that are listed
-- before they have a price. A price of 0 means "not priced yet": shown on the site, never sold.

create table public.product_options (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('CHOCOLATE','FILLING','NUT','SHAPE')),
  name_en text not null check (length(name_en) between 1 and 80),
  name_ar text not null check (length(name_ar) between 1 and 80),
  display_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (kind, name_en)
);
alter table public.product_options enable row level security;
grant select on public.product_options to anon, authenticated;
grant insert, update, delete on public.product_options to authenticated;
create policy product_options_read on public.product_options for select to anon, authenticated using (true);
create policy product_options_write on public.product_options for all to authenticated
  using ((select public.has_permission('catalog.manage'))) with check ((select public.has_permission('catalog.manage')));

alter table public.products
  add column is_new boolean not null default false,
  add column chocolate_id uuid references public.product_options(id) on delete set null,
  add column filling_id uuid references public.product_options(id) on delete set null,
  add column nut_id uuid references public.product_options(id) on delete set null,
  add column shape_id uuid references public.product_options(id) on delete set null;
create index products_chocolate_idx on public.products(chocolate_id);
create index products_filling_idx on public.products(filling_id);
create index products_nut_idx on public.products(nut_id);
create index products_shape_idx on public.products(shape_id);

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
     where v.id = r.vid and v.is_active and v.price > 0;      -- price 0 = "not priced yet": it cannot be sold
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

-- ===== 20261215100000_mix_box.sql =====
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

-- ===== 20261216100000_mix_kinds.sql =====
-- A second kind of mix: a product with mix_shape_ids and no piece count is filled with two or more kinds of the
-- customer's choice (a jar of mixed candy), not with a counted number of pieces.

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
      -- With a piece count: exactly that many. Without one: two or more different kinds, each named once.
      -- Either way every pick is a product on sale in an allowed shape.
      if r.picks is null
         or (z.pieces is not null and jsonb_array_length(r.picks) <> z.pieces)
         or (z.pieces is null and (jsonb_array_length(r.picks) < 2
              or jsonb_array_length(r.picks) <> (select count(distinct x) from jsonb_array_elements_text(r.picks) x)))
         or exists (
           select 1 from jsonb_array_elements_text(r.picks) x where not exists (
             select 1 from public.products c where c.id = x::uuid and c.status = 'ACTIVE' and c.shape_id = any (z.mix_shape_ids) and cardinality(c.mix_shape_ids) = 0)) then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'BOX_INCOMPLETE'));
        continue;
      end if;
      select string_agg(coalesce(t.en, t.ar) || case when z.pieces is null then '' else ' ×' || t.n end, ', ' order by t.en),
             string_agg(coalesce(t.ar, t.en) || case when z.pieces is null then '' else ' ×' || t.n end, '، ' order by t.en)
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

-- ===== 20261217100000_set_stock.sql =====
-- "How many do you have": set a size's stock to a number (0 = out of stock) in one step.
create function public.set_stock(p_variant uuid, p_quantity int)
returns void language plpgsql security definer set search_path = '' as $$
declare cur int;
begin
  if not (public.is_trusted_context() or public.has_permission('inventory.manage')) then
    raise exception 'not allowed to adjust stock' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 100000 then raise exception 'invalid quantity' using errcode = '23514'; end if;
  select quantity into cur from public.inventory where variant_id = p_variant for update;   -- a sale cannot slip in between
  if not found then raise exception 'unknown variant'; end if;
  if cur <> p_quantity then
    perform public.adjust_stock(p_variant, p_quantity - cur, 'MANUAL_CORRECTION', 'تعديل الكمية من لوحة التحكم / Quantity set by staff');
  end if;
end $$;
revoke all on function public.set_stock(uuid, int) from public, anon;
grant execute on function public.set_stock(uuid, int) to authenticated, service_role;

-- A kind that has run out can no longer be chosen for a mix.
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
      -- With a piece count: exactly that many. Without one: two or more different kinds, each named once.
      -- Either way every pick is a product on sale in an allowed shape.
      if r.picks is null
         or (z.pieces is not null and jsonb_array_length(r.picks) <> z.pieces)
         or (z.pieces is null and (jsonb_array_length(r.picks) < 2
              or jsonb_array_length(r.picks) <> (select count(distinct x) from jsonb_array_elements_text(r.picks) x)))
         or exists (
           select 1 from jsonb_array_elements_text(r.picks) x where not exists (
             select 1 from public.products c where c.id = x::uuid and c.status = 'ACTIVE' and c.shape_id = any (z.mix_shape_ids) and cardinality(c.mix_shape_ids) = 0
               and exists (select 1 from public.product_variants cv join public.inventory ci on ci.variant_id = cv.id
                            where cv.product_id = c.id and cv.is_active and ci.quantity > 0))) then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'BOX_INCOMPLETE'));
        continue;
      end if;
      select string_agg(coalesce(t.en, t.ar) || case when z.pieces is null then '' else ' ×' || t.n end, ', ' order by t.en),
             string_agg(coalesce(t.ar, t.en) || case when z.pieces is null then '' else ' ×' || t.n end, '، ' order by t.en)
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

-- ===== 20261218100000_shopify_orders.sql =====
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

-- ===== 20261219100000_meta_capi.sql =====
-- Meta Conversions API (server-side Purchase events). ADDITIVE ONLY: two new tables and a few functions; no existing table is changed.
--
-- Event policy (also in docs/META-TRACKING.md):
--   Cash on Delivery : one Purchase when the website order is created.
--   InstaPay         : one Purchase when staff CONFIRM the payment (payment_status becomes PAID), never on order creation or on a receipt upload.
-- The trigger only inserts an outbox row. The server sends it afterwards, so Meta being down can never block or break an order.
-- (order_id, event_name) is UNIQUE, so one order can never produce two Purchases however often a status changes or a request is retried.

create table public.meta_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  event_name text not null check (event_name in ('Purchase')),
  event_id text not null check (length(event_id) between 8 and 80),     -- shared with the browser copy so Meta de-duplicates
  event_time timestamptz not null default now(),
  status text not null default 'PENDING' check (status in ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED')),
  attempts int not null default 0,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  last_error text check (length(last_error) <= 200),                     -- a short code only, never a response body
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (order_id, event_name),
  unique (event_id)
);
create index meta_events_due_idx on public.meta_events (created_at) where status in ('PENDING', 'FAILED', 'SENDING');

-- What Meta needs to match the visitor, kept only for orders where the visitor ACCEPTED tracking.
-- IP and browser are wiped as soon as the event is delivered or skipped.
create table public.order_tracking_context (
  order_id uuid primary key references public.orders(id) on delete cascade,
  consent boolean not null,
  fbp text check (length(fbp) <= 120),
  fbc text check (length(fbc) <= 200),
  client_ip text check (length(client_ip) <= 64),
  client_user_agent text check (length(client_user_agent) <= 400),
  source_url text check (length(source_url) <= 500),
  created_at timestamptz not null default now()
);

alter table public.meta_events enable row level security;
alter table public.order_tracking_context enable row level security;
revoke all on public.meta_events, public.order_tracking_context from public, anon, authenticated;
grant select, insert, update on public.meta_events to service_role;
grant select, insert, update, delete on public.order_tracking_context to service_role;
-- No policies on purpose: only the server (service role) can read or write these tables.

create function public.orders_enqueue_meta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'WEBSITE' and (
       (tg_op = 'INSERT' and new.payment_method = 'COD')
    or (tg_op = 'UPDATE' and new.payment_method = 'INSTAPAY' and new.payment_status = 'PAID' and old.payment_status is distinct from 'PAID')) then
    insert into public.meta_events (order_id, event_name, event_id) values (new.id, 'Purchase', 'purchase_' || new.order_number) on conflict do nothing;
  end if;
  return null;
exception when others then
  return null;      -- tracking must never stop an order
end $$;
revoke all on function public.orders_enqueue_meta() from public, anon, authenticated;
create trigger orders_meta after insert or update on public.orders for each row execute function public.orders_enqueue_meta();

-- A worker takes up to p_limit due events. SKIP LOCKED: the cron run and the order that just happened never take the same row.
-- A row stuck in SENDING for 5 minutes (crashed worker) is taken again. Events older than 48 hours are skipped, not sent.
create function public.claim_meta_events(p_limit int default 10) returns setof public.meta_events
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.meta_events set status = 'SKIPPED', last_error = 'stale' where status in ('PENDING', 'FAILED', 'SENDING') and created_at < now() - interval '48 hours';
  return query
  with c as (
    select id from public.meta_events
     where attempts < 5 and (
       (status in ('PENDING', 'FAILED') and coalesce(next_attempt_at, created_at) <= now())
       or (status = 'SENDING' and claimed_at < now() - interval '5 minutes'))
     order by created_at limit greatest(1, least(coalesce(p_limit, 10), 25)) for update skip locked)
  update public.meta_events e set status = 'SENDING', claimed_at = now(), attempts = e.attempts + 1
    from c where e.id = c.id returning e.*;
end $$;
revoke all on function public.claim_meta_events(int) from public, anon, authenticated;
grant execute on function public.claim_meta_events(int) to service_role;

-- Records the outcome. SENT / SKIPPED wipe the IP and browser. RETRY backs off 1, 4, 16, 64 minutes and fails for good after 5 attempts.
-- WAIT gives the row back without counting the attempt (used while the order's tracking context is still being saved).
create function public.finish_meta_event(p_id uuid, p_result text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.meta_events;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_result not in ('SENT', 'SKIPPED', 'RETRY', 'WAIT') then raise exception 'invalid result'; end if;
  select * into e from public.meta_events where id = p_id for update;
  if not found or e.status in ('SENT', 'SKIPPED') then return; end if;
  if p_result = 'SENT' then
    update public.meta_events set status = 'SENT', sent_at = now(), last_error = null where id = p_id;
  elsif p_result = 'SKIPPED' then
    update public.meta_events set status = 'SKIPPED', last_error = left(coalesce(p_error, 'skipped'), 200) where id = p_id;
  elsif p_result = 'WAIT' then
    update public.meta_events set status = 'PENDING', attempts = greatest(attempts - 1, 0), next_attempt_at = now() + interval '1 minute' where id = p_id;
  else
    update public.meta_events set status = case when e.attempts >= 5 then 'FAILED' else 'PENDING' end, last_error = left(coalesce(p_error, 'error'), 200),
           next_attempt_at = now() + make_interval(mins => power(4, greatest(e.attempts - 1, 0))::int) where id = p_id;
  end if;
  if p_result in ('SENT', 'SKIPPED') or (p_result = 'RETRY' and e.attempts >= 5) then
    update public.order_tracking_context set client_ip = null, client_user_agent = null where order_id = e.order_id;
  end if;
end $$;
revoke all on function public.finish_meta_event(uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_meta_event(uuid, text, text) to service_role;

-- Called by the server right after an order is placed, only when the visitor accepted tracking.
create function public.save_order_tracking(p_order uuid, p_consent boolean, p_fbp text, p_fbc text, p_ip text, p_ua text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.order_tracking_context (order_id, consent, fbp, fbc, client_ip, client_user_agent, source_url)
  values (p_order, coalesce(p_consent, false), left(nullif(p_fbp, ''), 120), left(nullif(p_fbc, ''), 200), left(nullif(p_ip, ''), 64), left(nullif(p_ua, ''), 400), left(nullif(p_url, ''), 500))
  on conflict (order_id) do nothing;
end $$;
revoke all on function public.save_order_tracking(uuid, boolean, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_order_tracking(uuid, boolean, text, text, text, text, text) to service_role;

-- Everything the sender needs for one event, taken from the database (the value is the real order total, never a browser number).
create function public.meta_event_payload(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'event_id', e.event_id, 'event_name', e.event_name, 'event_time', extract(epoch from e.event_time)::bigint, 'age_seconds', extract(epoch from now() - e.created_at)::int,
    'order', jsonb_build_object('number', o.order_number, 'total', o.total, 'status', o.status, 'name', o.customer_name, 'phone', o.phone, 'locale', o.customer_locale),
    'items', coalesce((select jsonb_agg(jsonb_build_object('variant_id', i.variant_id, 'qty', i.quantity)) from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'ctx', (select to_jsonb(c) - 'order_id' - 'created_at' from public.order_tracking_context c where c.order_id = o.id))
  into r from public.meta_events e join public.orders o on o.id = e.order_id where e.id = p_id;
  return r;
end $$;
revoke all on function public.meta_event_payload(uuid) from public, anon, authenticated;
grant execute on function public.meta_event_payload(uuid) to service_role;

-- ===== 20261220100000_site_analytics.sql =====
-- First-party site analytics (visitors, sessions, sources, products, funnel, live activity). ADDITIVE ONLY: two new tables and four functions.
--
-- Privacy by design:
--   * Only recorded after the visitor accepts the cookie banner (enforced in the browser) and never when "Do Not Track" / Global Privacy Control is on.
--   * No IP address, no browser string, no name/phone/email is stored. The visitor id is a random value created in the visitor's own browser.
--   * Country is the two-letter code Cloudflare provides. Events older than 180 days are deleted by the daily maintenance run.
--   * Both tables have RLS on with NO policies: only the server (service role) can read or write them. The dashboard reads them through site_analytics().
-- event_id is UNIQUE, so a retried or double-sent batch can never count twice.

create table public.site_events (
  id bigint generated always as identity primary key,
  event_id text not null unique check (length(event_id) between 8 and 64),
  created_at timestamptz not null default now(),
  visitor_id text not null check (length(visitor_id) between 8 and 64),
  session_id text not null check (length(session_id) between 8 and 64),
  event text not null check (event in ('page_view', 'product_view', 'search', 'add_to_cart', 'remove_from_cart', 'begin_checkout', 'order_placed')),
  path text check (length(path) <= 200),
  product text check (length(product) <= 120),
  item_id text check (length(item_id) <= 64),
  order_number text check (length(order_number) <= 40),
  source text check (length(source) <= 80),
  medium text check (length(medium) <= 60),
  campaign text check (length(campaign) <= 100),
  first_source text check (length(first_source) <= 80),
  first_medium text check (length(first_medium) <= 60),
  first_campaign text check (length(first_campaign) <= 100),
  referrer_host text check (length(referrer_host) <= 100),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  country text check (length(country) = 2),
  lang text check (length(lang) = 2)
);
create index site_events_created_idx on public.site_events (created_at);
create index site_events_session_idx on public.site_events (session_id);
create index site_events_visitor_idx on public.site_events (visitor_id, created_at);
create index site_events_event_idx on public.site_events (event, created_at);

-- One row per open session, refreshed by a light heartbeat. Powers "visitors right now". Cleared after a day.
create table public.site_live (
  session_id text primary key check (length(session_id) between 8 and 64),
  visitor_id text not null check (length(visitor_id) between 8 and 64),
  path text check (length(path) <= 200),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  country text check (length(country) = 2),
  last_seen timestamptz not null default now()
);
create index site_live_seen_idx on public.site_live (last_seen);

alter table public.site_events enable row level security;
alter table public.site_live enable row level security;
revoke all on public.site_events, public.site_live from public, anon, authenticated;
grant select, insert, delete on public.site_events to service_role;
grant select, insert, update, delete on public.site_live to service_role;
grant usage, select on sequence public.site_events_id_seq to service_role;
-- No policies on purpose.

-- The whole dashboard in one call. Days are Cairo calendar days. p_from is inclusive, p_to exclusive.
create function public.site_analytics(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'invalid range'; end if;

  with ev as (select * from public.site_events where created_at >= p_from and created_at < p_to),
  sess as (
    select session_id,
           (array_agg(visitor_id order by created_at))[1] visitor_id,
           min(created_at) started,
           count(*) filter (where event = 'page_view') pages,
           count(*) n,
           coalesce((array_agg(source order by created_at))[1], 'direct') source,
           coalesce((array_agg(medium order by created_at))[1], 'none') medium,
           (array_agg(campaign order by created_at) filter (where campaign is not null))[1] campaign,
           (array_agg(device order by created_at))[1] device,
           (array_agg(country order by created_at))[1] country,
           (array_agg(lang order by created_at))[1] lang,
           (array_agg(referrer_host order by created_at) filter (where referrer_host is not null))[1] referrer_host,
           bool_or(event = 'product_view') pv, bool_or(event = 'add_to_cart') atc,
           bool_or(event = 'begin_checkout') bc, bool_or(event = 'order_placed') op
      from ev group by session_id),
  vis as (
    select visitor_id, count(*) sessions,
           (array_agg(first_source order by created_at) filter (where first_source is not null))[1] first_source,
           (array_agg(first_medium order by created_at) filter (where first_medium is not null))[1] first_medium,
           not exists (select 1 from public.site_events o where o.visitor_id = ev.visitor_id and o.created_at < p_from) is_new
      from ev group by visitor_id),
  orders_in as (
    select distinct on (e.order_number) e.order_number, e.session_id, o.total
      from ev e join public.orders o on o.order_number = e.order_number and o.source = 'WEBSITE' and o.status <> 'CANCELLED'
     where e.event = 'order_placed' order by e.order_number, e.created_at),
  days as (select (d at time zone 'Africa/Cairo')::date as day from generate_series(
      date_trunc('day', p_from at time zone 'Africa/Cairo'), date_trunc('day', (p_to - interval '1 second') at time zone 'Africa/Cairo'), interval '1 day') d)
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'visitors', (select count(*) from vis), 'sessions', (select count(*) from sess),
        'pageviews', coalesce((select sum(pages) from sess), 0),
        'bounces', (select count(*) from sess where n <= 1),
        'new_visitors', (select count(*) from vis where is_new), 'returning_visitors', (select count(*) from vis where not is_new),
        'orders', (select count(*) from orders_in), 'revenue', coalesce((select sum(total) from orders_in), 0))),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', to_char(d.day, 'YYYY-MM-DD'),
        'visitors', (select count(distinct e.visitor_id) from ev e where (e.created_at at time zone 'Africa/Cairo')::date = d.day),
        'sessions', (select count(distinct e.session_id) from ev e where (e.created_at at time zone 'Africa/Cairo')::date = d.day),
        'pageviews', (select count(*) from ev e where e.event = 'page_view' and (e.created_at at time zone 'Africa/Cairo')::date = d.day),
        'orders', (select count(*) from orders_in oi join ev e on e.session_id = oi.session_id and e.event = 'order_placed' and e.order_number = oi.order_number and (e.created_at at time zone 'Africa/Cairo')::date = d.day)
      ) order by d.day) from days d), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (
        select jsonb_build_object('source', s.source, 'medium', s.medium, 'sessions', count(*), 'visitors', count(distinct s.visitor_id),
          'carts', count(*) filter (where s.atc), 'checkouts', count(*) filter (where s.bc), 'orders', count(*) filter (where s.op),
          'revenue', coalesce(sum((select sum(oi.total) from orders_in oi where oi.session_id = s.session_id)), 0)) x
          from sess s group by s.source, s.medium order by count(*) desc limit 30) q), '[]'::jsonb),
    'first_touch', coalesce((select jsonb_agg(x order by (x->>'visitors')::int desc) from (
        select jsonb_build_object('source', coalesce(first_source, 'direct'), 'medium', coalesce(first_medium, 'none'), 'visitors', count(*)) x
          from vis group by first_source, first_medium order by count(*) desc limit 20) q), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (
        select jsonb_build_object('campaign', s.campaign, 'sessions', count(*), 'orders', count(*) filter (where s.op)) x
          from sess s where s.campaign is not null group by s.campaign order by count(*) desc limit 20) q), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (
        select jsonb_build_object('host', referrer_host, 'sessions', count(*)) x from sess where referrer_host is not null group by referrer_host order by count(*) desc limit 15) q), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(x order by (x->>'views')::int desc) from (
        select jsonb_build_object('path', path, 'views', count(*), 'visitors', count(distinct visitor_id)) x
          from ev where event = 'page_view' and path is not null group by path order by count(*) desc limit 20) q), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(x order by (x->>'views')::int desc, (x->>'carts')::int desc) from (
        select jsonb_build_object('product', product, 'views', count(*) filter (where event = 'product_view'), 'carts', count(*) filter (where event = 'add_to_cart'),
          'removed', count(*) filter (where event = 'remove_from_cart')) x
          from ev where product is not null and event in ('product_view', 'add_to_cart', 'remove_from_cart') group by product order by count(*) desc limit 30) q), '[]'::jsonb),
    'searches', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('term', lower(product), 'n', count(*)) x from ev where event = 'search' and product is not null group by lower(product) order by count(*) desc limit 15) q), '[]'::jsonb),
    'funnel', (select jsonb_build_object('sessions', count(*), 'product_view', count(*) filter (where pv), 'add_to_cart', count(*) filter (where atc),
        'begin_checkout', count(*) filter (where bc), 'order_placed', count(*) filter (where op)) from sess),
    'devices', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (select jsonb_build_object('device', coalesce(device, 'desktop'), 'sessions', count(*)) x from sess group by device) q), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (select jsonb_build_object('country', country, 'sessions', count(*)) x from sess where country is not null group by country order by count(*) desc limit 10) q), '[]'::jsonb),
    'languages', coalesce((select jsonb_agg(x order by (x->>'sessions')::int desc) from (select jsonb_build_object('lang', lang, 'sessions', count(*)) x from sess where lang is not null group by lang) q), '[]'::jsonb),
    'visit_counts', (select jsonb_build_object('once', count(*) filter (where sessions = 1), 'twice', count(*) filter (where sessions = 2), 'three_plus', count(*) filter (where sessions >= 3)) from vis)
  ) into r;
  return r;
end $$;
revoke all on function public.site_analytics(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.site_analytics(timestamptz, timestamptz) to service_role;

-- Who is on the site right now (heartbeat in the last 5 minutes) and the latest activity. No identifiers are returned.
create function public.site_live_now() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'active', (select count(*) from public.site_live where last_seen > now() - interval '5 minutes'),
    'pages', coalesce((select jsonb_agg(x) from (select jsonb_build_object('path', path, 'n', count(*)) x from public.site_live
        where last_seen > now() - interval '5 minutes' and path is not null group by path order by count(*) desc limit 8) q), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(x) from (select jsonb_build_object('at', created_at, 'event', event, 'path', path, 'product', product, 'country', country, 'device', device) x
        from public.site_events order by id desc limit 20) q), '[]'::jsonb));
end $$;
revoke all on function public.site_live_now() from public, anon, authenticated;
grant execute on function public.site_live_now() to service_role;

-- Heartbeat: keeps one row per open session fresh.
create function public.site_live_touch(p_session text, p_visitor text, p_path text, p_device text, p_country text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.site_live (session_id, visitor_id, path, device, country, last_seen)
  values (left(p_session, 64), left(p_visitor, 64), left(p_path, 200), case when p_device in ('mobile', 'tablet', 'desktop') then p_device end, case when length(p_country) = 2 then upper(p_country) end, now())
  on conflict (session_id) do update set path = excluded.path, last_seen = now();
end $$;
revoke all on function public.site_live_touch(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.site_live_touch(text, text, text, text, text) to service_role;

-- Retention: run by the daily maintenance job.
create function public.site_analytics_purge(p_days int default 180) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.site_live where last_seen < now() - interval '1 day';
  delete from public.site_events where created_at < now() - make_interval(days => greatest(coalesce(p_days, 180), 30));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.site_analytics_purge(int) from public, anon, authenticated;
grant execute on function public.site_analytics_purge(int) to service_role;

-- ===== 20261221100000_gift_boxes.sql =====
-- Marks a product as a filling choice inside a gift box (see supabase/seed_gift_boxes.sql). Such products are never listed, searched,
-- put in the sitemap or sold on their own. ADDITIVE ONLY: one new column with a default, nothing else changes.
alter table public.products add column is_component boolean not null default false;

-- ===== 20261226100000_load_hardening.sql =====
-- Found in the pre-launch load and security review. ADDITIVE: no table, column or row is removed.
--
-- 1. Anyone can send analytics events (that is how the page counts visits). A flood of invented events could fill the free 500 MB database,
--    and a full database is read-only: no more orders. Events now stop at a ceiling, and the daily purge keeps the table below it.
-- 2. The per-visitor limiter deleted every expired row of everybody on each call, reading the whole table and making simultaneous
--    customers wait for each other. It now removes a few at a time and skips rows somebody else is removing.

create function public.stop_when_full() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- reltuples is the planner's row estimate: free to read, kept current by autovacuum
  if (select reltuples from pg_catalog.pg_class where oid = tg_relid) > tg_argv[0]::real then return null; end if;
  return new;
end $$;
revoke all on function public.stop_when_full() from public, anon, authenticated;

create trigger site_events_ceiling before insert on public.site_events for each row execute function public.stop_when_full('400000');
create trigger site_live_ceiling before insert on public.site_live for each row execute function public.stop_when_full('50000');

create or replace function public.site_analytics_purge(p_days int default 180) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; m int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.site_events where created_at < now() - make_interval(days => greatest(coalesce(p_days, 180), 30));
  get diagnostics n = row_count;
  -- the newest 300,000 events are kept
  delete from public.site_events where id <= (select id from public.site_events order by id desc offset 300000 limit 1);
  get diagnostics m = row_count;
  delete from public.site_live where last_seen < now() - interval '1 day';
  return n + m;
end $$;

create index rate_hits_created_idx on public.rate_hits (created_at);

create or replace function public.take_rate_slot(p_action text, p_key text, p_max int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext(p_action || p_key));       -- parallel requests cannot slip past the count
  delete from public.rate_hits where ctid = any (array(
    select ctid from public.rate_hits where created_at < now() - interval '1 day' order by created_at limit 20 for update skip locked));
  select count(*) into n from public.rate_hits
   where action = p_action and key = p_key and created_at > now() - make_interval(secs => p_window_seconds);
  if n >= p_max then return false; end if;
  insert into public.rate_hits (action, key) values (p_action, p_key);
  return true;
end $$;

-- ===== 20261229100000_delivery_governorates.sql =====
-- Delivery areas are grouped by governorate: the customer picks Cairo or Giza first, then an area inside it.
-- The fee stays on the area. distance_km is a note for the shop (road distance used to choose the fee); prices never read it.
alter table public.delivery_zones
  add column if not exists governorate text check (governorate is null or governorate in ('CAIRO', 'GIZA')),
  add column if not exists distance_km numeric(6,1) check (distance_km is null or distance_km >= 0);

-- ===== 20261231170000_edit_order_items.sql =====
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
