-- Cookie pops bundle: two 8-piece jars, 210 EGP for the customer.
-- Run once, after the photo in public/img is live. Running it again changes nothing. Orders are never touched.
--
-- The list price is what two jars cost one by one at list price (2 x 155 = 310) and the sale price is 210. The customer pays the lower of
-- the sale price and the site offer, so 210 stays 210 under the 20% offer (310 less 20% is 248) and after that offer ends.
do $$
declare jar public.product_variants; pid constant uuid := 'b7d3f0a1-5c28-4e6b-9a47-3e1d8c5f2b60'; vid uuid;
begin
  if exists (select 1 from public.products where id = pid) then return; end if;
  select * into strict jar from public.product_variants where sku = 'MD-COOKIE-POPS-M';

  insert into public.products (id, slug, status, display_order, is_featured, chocolate_id)
    select pid, 'cookie-pops-2-jars', 'ACTIVE', display_order - 1, true, chocolate_id from public.products where id = jar.product_id;
  insert into public.product_translations (product_id, locale, name, description) values
    (pid, 'en', 'Cookie Pops Offer: 2 Jars', 'Two jars of cookie pops, 8 pieces in each jar (16 in total). Chocolate chip cookie balls, half dipped in milk chocolate.'),
    (pid, 'ar', 'عرض كوكي بوبس: 2 برطمان', 'برطمانين كوكي بوبس، كل برطمان فيه 8 قطع (16 قطعة في العرض). كور كوكيز بحبيبات الشوكولاتة، نصها متغطّي شوكولاتة بالحليب.');
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, sale_price)
    values (pid, 'MD-COOKIE-POPS-2JARS', '2 jars · 8 pops each', '2 برطمان · كل برطمان 8 كرات', jar.price * 2, 210) returning id into vid;
  insert into public.bundle_items (bundle_product_id, variant_id, quantity) values (pid, jar.id, 2);
  insert into public.variant_costs (variant_id, cost) select vid, cost * 2 from public.variant_costs where variant_id = jar.id;
  update public.inventory set quantity = 100 where variant_id = vid;      -- like the other products, not a real count
  insert into public.product_categories (product_id, category_id) select pid, category_id from public.product_categories where product_id = jar.product_id;
  insert into public.product_images (product_id, storage_path, alt_en, alt_ar, is_primary)
    values (pid, pid || '/5d4e9f13-7b62-4c0a-8e35-91a6c2d7f048.webp', 'Two jars of Melty cookie pops', 'برطمانين كوكي بوبس من ميلتي', true);
end $$;
