-- The real menu. Run once after 20261214100000_menu_catalog.sql; running it again changes nothing.
-- Prices, weights, descriptions, ingredients, photos and stock are left empty for the owner.
insert into public.product_options (kind, name_en, name_ar, display_order) values ('CHOCOLATE', 'Milk', 'ميلك', 0) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('CHOCOLATE', 'Dark', 'دارك', 1) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('CHOCOLATE', 'White', 'وايت', 2) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('FILLING', 'Caramel', 'كراميل', 0) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('FILLING', 'Almond cream', 'كريمة لوز', 1) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('FILLING', 'Milk cream', 'كريمة حليب', 2) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('NUT', 'Almond', 'لوز', 0) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('NUT', 'Hazelnut', 'بندق', 1) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('SHAPE', 'Filled bar', 'بار بحشوة', 0) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('SHAPE', 'Nut bar', 'بار مكسرات', 1) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('SHAPE', 'Hearts', 'قلوب', 2) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('SHAPE', 'Roses', 'ورد', 3) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('SHAPE', 'Squares', 'مربعات', 4) on conflict (kind, name_en) do nothing;
insert into public.product_options (kind, name_en, name_ar, display_order) values ('SHAPE', 'Ruler', 'مسطرة', 5) on conflict (kind, name_en) do nothing;
with c as (insert into public.categories (slug, display_order) values ('chocolates', 0) on conflict (slug) do nothing returning id)
insert into public.category_translations (category_id, locale, name) select id, v.l, v.n from c, (values ('en', 'Chocolates'), ('ar', 'الشوكولاتة')) v(l, n);
with c as (insert into public.categories (slug, display_order) values ('cookie-pops', 1) on conflict (slug) do nothing returning id)
insert into public.category_translations (category_id, locale, name) select id, v.l, v.n from c, (values ('en', 'Cookie pops'), ('ar', 'كوكي بوبس')) v(l, n);
with c as (insert into public.categories (slug, display_order) values ('candy', 2) on conflict (slug) do nothing returning id)
insert into public.category_translations (category_id, locale, name) select id, v.l, v.n from c, (values ('en', 'Candy'), ('ar', 'كاندي')) v(l, n);
with c as (insert into public.categories (slug, display_order) values ('dried-fruits', 3) on conflict (slug) do nothing returning id)
insert into public.category_translations (category_id, locale, name) select id, v.l, v.n from c, (values ('en', 'Dried fruits'), ('ar', 'فواكه مجففة')) v(l, n);
with c as (insert into public.categories (slug, display_order) values ('gift-boxes', 4) on conflict (slug) do nothing returning id)
insert into public.category_translations (category_id, locale, name) select id, v.l, v.n from c, (values ('en', 'Gift boxes'), ('ar', 'بوكسات الهدايا')) v(l, n);

with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-caramel-bar', 'ACTIVE', 0, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Filled bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk – Caramel'), ('ar', 'ميلك كراميل')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-CARAMEL-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-almond-cream-bar', 'ACTIVE', 1, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Almond cream'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Filled bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk – Almond Cream'), ('ar', 'ميلك كريمة لوز')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-ALMOND-CREAM-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-milk-cream-bar', 'ACTIVE', 2, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Milk cream'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Filled bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk – Milk Cream'), ('ar', 'ميلك كريمة حليب')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-MILK-CREAM-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-caramel-bar', 'ACTIVE', 3, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Filled bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark – Caramel'), ('ar', 'دارك كراميل')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-CARAMEL-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-almond-cream-bar', 'ACTIVE', 4, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Almond cream'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Filled bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark – Almond Cream'), ('ar', 'دارك كريمة لوز')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-ALMOND-CREAM-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-milk-cream-bar', 'ACTIVE', 5, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Milk cream'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Filled bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark – Milk Cream'), ('ar', 'دارك كريمة حليب')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-MILK-CREAM-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('white-almond-cream-bar', 'ACTIVE', 6, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'White'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Almond cream'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Filled bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'White – Almond Cream'), ('ar', 'وايت كريمة لوز')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-WHITE-ALMOND-CREAM-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('white-almond-bar', 'ACTIVE', 7, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'White'), null, (select id from public.product_options where kind = 'NUT' and name_en = 'Almond'), (select id from public.product_options where kind = 'SHAPE' and name_en = 'Nut bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'White Almond'), ('ar', 'وايت لوز')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-WHITE-ALMOND-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('white-hazelnut-bar', 'ACTIVE', 8, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'White'), null, (select id from public.product_options where kind = 'NUT' and name_en = 'Hazelnut'), (select id from public.product_options where kind = 'SHAPE' and name_en = 'Nut bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'White Hazelnut'), ('ar', 'وايت بندق')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-WHITE-HAZELNUT-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-almond-bar', 'ACTIVE', 9, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), null, (select id from public.product_options where kind = 'NUT' and name_en = 'Almond'), (select id from public.product_options where kind = 'SHAPE' and name_en = 'Nut bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk Almond'), ('ar', 'ميلك لوز')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-ALMOND-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-hazelnut-bar', 'ACTIVE', 10, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), null, (select id from public.product_options where kind = 'NUT' and name_en = 'Hazelnut'), (select id from public.product_options where kind = 'SHAPE' and name_en = 'Nut bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk Hazelnut'), ('ar', 'ميلك بندق')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-HAZELNUT-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-almond-bar', 'ACTIVE', 11, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), null, (select id from public.product_options where kind = 'NUT' and name_en = 'Almond'), (select id from public.product_options where kind = 'SHAPE' and name_en = 'Nut bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark Almond'), ('ar', 'دارك لوز')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-ALMOND-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-hazelnut-bar', 'ACTIVE', 12, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), null, (select id from public.product_options where kind = 'NUT' and name_en = 'Hazelnut'), (select id from public.product_options where kind = 'SHAPE' and name_en = 'Nut bar')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark Hazelnut'), ('ar', 'دارك بندق')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-HAZELNUT-BAR', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-hearts', 'ACTIVE', 13, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Hearts')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk Hearts'), ('ar', 'قلوب ميلك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-HEARTS', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-hearts', 'ACTIVE', 14, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Hearts')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark Hearts'), ('ar', 'قلوب دارك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-HEARTS', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-roses', 'ACTIVE', 15, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Roses')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk Roses'), ('ar', 'ورد ميلك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-ROSES', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-roses', 'ACTIVE', 16, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Roses')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark Roses'), ('ar', 'ورد دارك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-ROSES', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-squares', 'ACTIVE', 17, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Squares')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk Squares'), ('ar', 'مربعات ميلك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-SQUARES', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-squares', 'ACTIVE', 18, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), (select id from public.product_options where kind = 'FILLING' and name_en = 'Caramel'), null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Squares')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark Squares'), ('ar', 'مربعات دارك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-SQUARES', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('white-ruler', 'ACTIVE', 19, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'White'), null, null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Ruler')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'White Ruler'), ('ar', 'مسطرة وايت')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-WHITE-RULER', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('milk-ruler', 'ACTIVE', 20, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Milk'), null, null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Ruler')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Milk Ruler'), ('ar', 'مسطرة ميلك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-MILK-RULER', 0 from p;
with p as (insert into public.products (slug, status, display_order, chocolate_id, filling_id, nut_id, shape_id)
    values ('dark-ruler', 'ACTIVE', 21, (select id from public.product_options where kind = 'CHOCOLATE' and name_en = 'Dark'), null, null, (select id from public.product_options where kind = 'SHAPE' and name_en = 'Ruler')) on conflict (slug) do nothing returning id),
  t as (insert into public.product_translations (product_id, locale, name) select id, v.l, v.n from p, (values ('en', 'Dark Ruler'), ('ar', 'مسطرة دارك')) v(l, n)),
  c as (insert into public.product_categories (product_id, category_id) select p.id, c.id from p, public.categories c where c.slug = 'chocolates')
insert into public.product_variants (product_id, sku, price) select id, 'MD-DARK-RULER', 0 from p;
