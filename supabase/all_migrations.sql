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
