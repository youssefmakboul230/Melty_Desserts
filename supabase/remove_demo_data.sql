-- Removes ONLY the demo data created by seed.dev.sql (slugs 'demo-%', SKUs 'DEMO-%'). Safe: refuses if any demo item has orders.
do $$
begin
  if exists (select 1 from public.order_items oi join public.product_variants v on v.id = oi.variant_id where v.sku like 'DEMO-%') then
    raise exception 'Demo products appear in orders; archive them (status = ARCHIVED) instead of deleting.';
  end if;
  delete from public.product_variants where sku like 'DEMO-%';
  delete from public.products where slug like 'demo-%';
  delete from public.categories where slug like 'demo-%';
end $$;
select (select count(*) from public.products) as products_left, (select count(*) from public.categories) as categories_left;

-- Checkout demo data (seed.checkout.dev.sql): demo zones and the DEMO10 code. Past orders keep their own zone snapshot.
delete from public.delivery_zones where name_en like '%(Demo)';
delete from public.discount_codes where code = 'DEMO10' and uses = 0;
