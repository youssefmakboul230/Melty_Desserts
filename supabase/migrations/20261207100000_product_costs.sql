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
