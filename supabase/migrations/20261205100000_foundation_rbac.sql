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
