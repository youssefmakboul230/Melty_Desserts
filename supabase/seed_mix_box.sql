-- The tenth gift box: "Mix Box". 12 pieces, the customer picks ANY shape (hearts / roses / squares), ANY chocolate (milk / dark / white) and ANY filling.
-- Run once after supabase/seed_gift_boxes.sql (running it again changes nothing).
--
-- It is built the same way as the other boxes: the choices are hidden products (is_component), one per shape x chocolate x filling:
-- 3 shapes x (6 milk + 6 dark + 4 white) = 48. Their slug is mix-<shape>-<chocolate>-<filling>; the shop uses it to show the step-by-step picker.

do $$
declare
  s_mix uuid; c_box uuid; pid uuid; sh record; ch record; f record; n int := 0;
begin
  if exists (select 1 from public.products where slug = 'mix-box') then return; end if;

  insert into public.product_options (kind, name_en, name_ar, display_order) values ('SHAPE', 'Mix box choice', 'خيارات بوكس الميكس', 92) on conflict (kind, name_en) do nothing;
  select id into s_mix from public.product_options where kind = 'SHAPE' and name_en = 'Mix box choice';
  select id into c_box from public.categories where slug = 'gift-boxes';
  if c_box is null then raise exception 'gift-boxes category not found: run seed_gift_boxes.sql first'; end if;

  for sh in select * from (values ('hearts', 'Hearts', 'قلوب', 0), ('roses', 'Roses', 'ورد', 1), ('squares', 'Squares', 'مربعات', 2)) as t(k, en, ar, ord) loop
    for ch in select * from (values ('milk', 'Milk', 'ميلك', 0), ('dark', 'Dark', 'دارك', 1), ('white', 'White', 'وايت', 2)) as t(k, en, ar, ord) loop
      for f in select * from (values
          ('almond', 0, 'Almond', 'لوز', true), ('hazelnut', 1, 'Hazelnut', 'بندق', true), ('plain', 2, 'Plain', 'سادة', true),
          ('caramel', 3, 'Caramel', 'كراميل', false), ('almond-cream', 4, 'Almond cream with almond', 'كريمة لوز مع اللوز', true), ('condensed-milk', 5, 'Condensed milk', 'حليب مكثف', false)
        ) as t(k, ord, en, ar, white) loop
        continue when ch.k = 'white' and not f.white;           -- white chocolate has no caramel and no condensed milk
        insert into public.products (slug, status, display_order, shape_id, is_component)
          values ('mix-' || sh.k || '-' || ch.k || '-' || f.k, 'ACTIVE', sh.ord * 100 + ch.ord * 10 + f.ord, s_mix, true) returning id into pid;
        insert into public.product_translations (product_id, locale, name) values
          (pid, 'en', ch.en || ' ' || sh.en || ' – ' || f.en), (pid, 'ar', sh.ar || ' ' || ch.ar || ' – ' || f.ar);
        insert into public.product_variants (product_id, sku, price) values (pid, upper('MD-MIX-' || sh.k || '-' || ch.k || '-' || f.k), 0);
        n := n + 1;
      end loop;
    end loop;
  end loop;
  if n <> 48 then raise exception 'expected 48 choices, created %', n; end if;

  insert into public.products (slug, status, display_order, pieces, mix_shape_ids) values ('mix-box', 'ACTIVE', 19, 12, array[s_mix]) returning id into pid;
  insert into public.product_translations (product_id, locale, name, description) values
    (pid, 'en', 'Mix Box', 'Twelve chocolates, entirely your choice: mix any shapes, any chocolate and any filling in one box.'),
    (pid, 'ar', 'بوكس ميكس', 'اثنتا عشرة قطعة شوكولاتة من اختيارك بالكامل: اخلط أي أشكال وأي نوع شوكولاتة وأي حشوة في علبة واحدة.');
  insert into public.product_variants (product_id, sku, label_en, label_ar, price) values (pid, 'MD-BOX-MIX', 'Box of 12', 'علبة ١٢ قطعة', 200);   -- 200 EGP is a PLACEHOLDER
  insert into public.product_categories (product_id, category_id) values (pid, c_box);

  update public.inventory set quantity = 100
   where variant_id in (select v.id from public.product_variants v join public.products p on p.id = v.product_id where p.slug = 'mix-box' or p.slug like 'mix-%');
end $$;
