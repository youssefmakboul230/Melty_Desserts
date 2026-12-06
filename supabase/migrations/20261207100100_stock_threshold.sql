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
