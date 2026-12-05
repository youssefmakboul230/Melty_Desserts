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
