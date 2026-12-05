-- DEVELOPMENT / DEMO DATA ONLY. Not production data. Every item is marked "(Demo)" / "(تجريبي)", slugs start with "demo-",
-- SKUs start with "DEMO-". No ingredient/allergen information is invented. No product images are created.
-- Run in the SQL Editor. Remove everything with supabase/remove_demo_data.sql before real products are added (or keep until then).
do $$
declare
  c_molded uuid; c_boxes uuid; c_nuts uuid; c_gift uuid;
  p uuid; v uuid;
begin
  insert into public.categories (slug, display_order) values ('demo-molded-chocolates', 10) returning id into c_molded;
  insert into public.categories (slug, display_order) values ('demo-chocolate-boxes', 20) returning id into c_boxes;
  insert into public.categories (slug, display_order) values ('demo-covered-nuts', 30) returning id into c_nuts;
  insert into public.categories (slug, display_order) values ('demo-gift-collections', 40) returning id into c_gift;
  insert into public.category_translations (category_id, locale, name, description) values
    (c_molded,'en','Molded Chocolates (Demo)','Demo category'), (c_molded,'ar','شوكولاتة مصبوبة (تجريبي)','فئة تجريبية'),
    (c_boxes,'en','Chocolate Boxes (Demo)','Demo category'),   (c_boxes,'ar','بوكسات الشوكولاتة (تجريبي)','فئة تجريبية'),
    (c_nuts,'en','Chocolate-Covered Nuts (Demo)','Demo category'), (c_nuts,'ar','مكسرات مغطاة بالشوكولاتة (تجريبي)','فئة تجريبية'),
    (c_gift,'en','Gift Collections (Demo)','Demo category'),   (c_gift,'ar','مجموعات الهدايا (تجريبي)','فئة تجريبية');

  -- helper pattern: product -> translations -> category -> variants -> stock
  insert into public.products (slug, is_featured, is_best_seller, display_order) values ('demo-dark-hearts', true, true, 10) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Dark Chocolate Hearts (Demo)','Demo product for development. Replace from the admin dashboard.'),
    (p,'ar','قلوب الشوكولاتة الداكنة (تجريبي)','منتج تجريبي للتطوير. استبدله من لوحة التحكم.');
  insert into public.product_categories values (p, c_molded);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, weight_grams, display_order) values (p,'DEMO-DH-250','250 g','٢٥٠ جم',180,250,1) returning id into v;
  update public.inventory set quantity = 40 where variant_id = v;
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, sale_price, weight_grams, display_order) values (p,'DEMO-DH-500','500 g','٥٠٠ جم',340,299,500,2) returning id into v;
  update public.inventory set quantity = 3 where variant_id = v;     -- low stock

  insert into public.products (slug, is_best_seller, display_order) values ('demo-milk-balls', true, 20) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Milk Chocolate Balls (Demo)','Demo product for development.'), (p,'ar','كرات الشوكولاتة بالحليب (تجريبي)','منتج تجريبي للتطوير.');
  insert into public.product_categories values (p, c_molded);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, weight_grams) values (p,'DEMO-MB-300','300 g','٣٠٠ جم',150,300) returning id into v;
  update public.inventory set quantity = 25 where variant_id = v;

  insert into public.products (slug, is_featured, display_order) values ('demo-filled-assortment', true, 30) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Filled Chocolate Assortment (Demo)','Demo product for development.'), (p,'ar','تشكيلة الشوكولاتة المحشوة (تجريبي)','منتج تجريبي للتطوير.');
  insert into public.product_categories values (p, c_molded), (p, c_boxes);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, display_order) values (p,'DEMO-FA-12','12 pieces','١٢ قطعة',260,1) returning id into v;
  update public.inventory set quantity = 18 where variant_id = v;
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, display_order) values (p,'DEMO-FA-24','24 pieces','٢٤ قطعة',480,2) returning id into v;
  update public.inventory set quantity = 12 where variant_id = v;

  insert into public.products (slug, display_order) values ('demo-almond-clusters', 40) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Chocolate-Covered Almonds (Demo)','Demo product for development.'), (p,'ar','لوز مغطى بالشوكولاتة (تجريبي)','منتج تجريبي للتطوير.');
  insert into public.product_categories values (p, c_nuts);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, sale_price, weight_grams) values (p,'DEMO-AL-200','200 g','٢٠٠ جم',140,119,200) returning id into v;
  update public.inventory set quantity = 30 where variant_id = v;

  insert into public.products (slug, display_order) values ('demo-hazelnut-nuts', 50) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Chocolate-Covered Hazelnuts (Demo)','Demo product for development.'), (p,'ar','بندق مغطى بالشوكولاتة (تجريبي)','منتج تجريبي للتطوير.');
  insert into public.product_categories values (p, c_nuts);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, weight_grams) values (p,'DEMO-HZ-200','200 g','٢٠٠ جم',155,200) returning id into v;
  update public.inventory set quantity = 0 where variant_id = v;     -- out of stock

  insert into public.products (slug, is_featured, is_best_seller, display_order) values ('demo-classic-gift-box', true, true, 60) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Classic Gift Box (Demo)','Demo product for development.'), (p,'ar','بوكس الهدايا الكلاسيك (تجريبي)','منتج تجريبي للتطوير.');
  insert into public.product_categories values (p, c_boxes), (p, c_gift);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, display_order) values (p,'DEMO-CB-S','Small','صغير',220,1) returning id into v;
  update public.inventory set quantity = 15 where variant_id = v;
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, display_order) values (p,'DEMO-CB-L','Large','كبير',420,2) returning id into v;
  update public.inventory set quantity = 9 where variant_id = v;

  insert into public.products (slug, is_featured, display_order) values ('demo-luxury-gift-box', true, 70) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Luxury Gift Box (Demo)','Demo product for development.'), (p,'ar','بوكس الهدايا الفاخر (تجريبي)','منتج تجريبي للتطوير.');
  insert into public.product_categories values (p, c_gift);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price, sale_price) values (p,'DEMO-LX-1','One size','مقاس واحد',650,585) returning id into v;
  update public.inventory set quantity = 7 where variant_id = v;

  insert into public.products (slug, display_order) values ('demo-seasonal-box', 80) returning id into p;
  insert into public.product_translations (product_id, locale, name, description) values
    (p,'en','Seasonal Limited Edition Box (Demo)','Demo product for development.'), (p,'ar','بوكس الإصدار الموسمي المحدود (تجريبي)','منتج تجريبي للتطوير.');
  insert into public.product_categories values (p, c_gift), (p, c_boxes);
  insert into public.product_variants (product_id, sku, label_en, label_ar, price) values (p,'DEMO-SE-1','One size','مقاس واحد',390) returning id into v;
  update public.inventory set quantity = 20 where variant_id = v;
end $$;
