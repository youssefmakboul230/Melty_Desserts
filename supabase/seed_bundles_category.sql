-- The "Bundles" section of the shop, first in the category list, with the two-jar cookie pops offer in it.
-- Run once after seed_cookie_pops_bundle.sql. Running it again changes nothing. A section with nothing on sale hides itself.
-- Bundles made in Admin > Bundles are added to it by themselves.
do $$
declare cid uuid;
begin
  if exists (select 1 from public.categories where slug = 'bundles') then return; end if;
  insert into public.categories (slug, display_order) values ('bundles', -1) returning id into cid;
  insert into public.category_translations (category_id, locale, name, description) values
    (cid, 'en', 'Bundles', 'Melty bundles: more sweets together for less.'),
    (cid, 'ar', 'باندلز', 'باندلز ميلتي: حلويات أكتر مع بعض بسعر أوفر.');
  insert into public.product_categories (product_id, category_id) select id, cid from public.products where slug = 'cookie-pops-2-jars';
end $$;
