-- Nine gift boxes (hearts / roses / squares x milk / white / dark). Each box holds 12 pieces and the customer chooses the filling of every piece.
-- Replaces the nine empty placeholder products (milk-hearts, dark-roses ... : no photo, no price, never ordered). Refuses to run if any of them was ordered.
--
-- Run once after 20261221100000_gift_boxes.sql (running it again changes nothing).
--
-- The filling choices are products too (so the existing "fill a box" logic, stock rules and order lines keep working), but they are marked
-- is_component = true: they never appear in the shop, categories, search or sitemap, and have no page of their own.

do $$
declare
  old_slugs text[] := array['milk-hearts','dark-hearts','white-hearts','milk-roses','dark-roses','white-roses','milk-squares','dark-squares','white-squares'];
  s_md uuid; s_w uuid; s_hearts uuid; s_roses uuid; s_squares uuid; c_box uuid;
  ch record; sh record; f record; pid uuid; n int := 0;
begin
  if exists (select 1 from public.products where slug = 'milk-hearts-box') then return; end if;     -- already seeded: running it again changes nothing
  if exists (select 1 from public.order_items oi join public.products p on p.id = oi.product_id where p.slug = any (old_slugs)) then
    raise exception 'The placeholder hearts/roses/squares products appear in orders; archive them instead of deleting.';
  end if;
  delete from public.product_variants where product_id in (select id from public.products where slug = any (old_slugs));     -- variants do not cascade
  delete from public.products where slug = any (old_slugs);

  insert into public.product_options (kind, name_en, name_ar, display_order) values
    ('SHAPE', 'Hearts', 'قلوب', 2), ('SHAPE', 'Roses', 'ورد', 3), ('SHAPE', 'Squares', 'مربعات', 4),
    ('SHAPE', 'Box choice (milk / dark)', 'خيارات البوكس (ميلك / دارك)', 90), ('SHAPE', 'Box choice (white)', 'خيارات البوكس (وايت)', 91)
  on conflict (kind, name_en) do nothing;
  insert into public.product_options (kind, name_en, name_ar, display_order) values
    ('CHOCOLATE', 'Milk', 'ميلك', 0), ('CHOCOLATE', 'Dark', 'دارك', 1), ('CHOCOLATE', 'White', 'وايت', 2) on conflict (kind, name_en) do nothing;
  select id into s_md from public.product_options where kind = 'SHAPE' and name_en = 'Box choice (milk / dark)';
  select id into s_w from public.product_options where kind = 'SHAPE' and name_en = 'Box choice (white)';
  select id into s_hearts from public.product_options where kind = 'SHAPE' and name_en = 'Hearts';
  select id into s_roses from public.product_options where kind = 'SHAPE' and name_en = 'Roses';
  select id into s_squares from public.product_options where kind = 'SHAPE' and name_en = 'Squares';

  insert into public.categories (slug, display_order) values ('gift-boxes', 4) on conflict (slug) do nothing;
  select id into c_box from public.categories where slug = 'gift-boxes';
  insert into public.category_translations (category_id, locale, name)
    select c_box, v.l, v.n from (values ('en', 'Gift boxes'), ('ar', 'بوكسات الهدايا')) v(l, n)
    where not exists (select 1 from public.category_translations t where t.category_id = c_box and t.locale = v.l);

  -- the choices: key, order, name_en, name_ar, in the white set too?
  for f in select * from (values
      ('almond', 0, 'Almond', 'لوز', true), ('hazelnut', 1, 'Hazelnut', 'بندق', true), ('plain', 2, 'Plain', 'سادة', true),
      ('caramel', 3, 'Caramel', 'كراميل', false), ('almond-cream', 4, 'Almond cream with almond', 'كريمة لوز مع اللوز', true), ('condensed-milk', 5, 'Condensed milk', 'حليب مكثف', false)
    ) as t(k, ord, en, ar, white) loop
    for sh in select * from (values ('md', s_md), ('w', s_w)) as t(set_key, shape) loop
      continue when sh.set_key = 'w' and not f.white;
      insert into public.products (slug, status, display_order, shape_id, is_component)
        values ('box-choice-' || sh.set_key || '-' || f.k, 'ACTIVE', f.ord, sh.shape, true) returning id into pid;
      insert into public.product_translations (product_id, locale, name) values (pid, 'en', f.en), (pid, 'ar', f.ar);
      insert into public.product_variants (product_id, sku, price) values (pid, upper('MD-CHOICE-' || sh.set_key || '-' || f.k), 0);
    end loop;
  end loop;

  -- the boxes
  for ch in select * from (values ('milk', 'Milk', 'ميلك', 'Milk', 0), ('white', 'White', 'وايت', 'White', 1), ('dark', 'Dark', 'دارك', 'Dark', 2)) as t(k, en, ar, opt, ord) loop
    for sh in select * from (values
        ('hearts', 'Hearts', 'قلوب', s_hearts, 0), ('roses', 'Roses', 'ورد', s_roses, 1), ('squares', 'Squares', 'مربعات', s_squares, 2)
      ) as t(k, en, ar, shape, ord) loop
      insert into public.products (slug, status, display_order, chocolate_id, shape_id, pieces, mix_shape_ids)
        values (ch.k || '-' || sh.k || '-box', 'ACTIVE', 20 + sh.ord * 3 + ch.ord,
                (select id from public.product_options where kind = 'CHOCOLATE' and name_en = ch.opt), sh.shape, 12,
                array[case when ch.k = 'white' then s_w else s_md end])
        returning id into pid;
      insert into public.product_translations (product_id, locale, name, description) values
        (pid, 'en', ch.en || ' ' || sh.en || ' Box',
         'Twelve ' || lower(ch.en) || ' chocolate ' || lower(sh.en) || ' in one box. You choose the filling of every piece.'),
        (pid, 'ar', 'بوكس ' || sh.ar || ' ' || ch.ar,
         'اثنتا عشرة قطعة شوكولاتة ' || ch.ar || ' على شكل ' || sh.ar || ' في علبة واحدة. اختر حشوة كل قطعة بنفسك.');
      insert into public.product_variants (product_id, sku, label_en, label_ar, price)
        values (pid, upper('MD-BOX-' || ch.k || '-' || sh.k), 'Box of 12', 'علبة ١٢ قطعة', 200);      -- 200 EGP is a PLACEHOLDER: the owner sets the real price in the admin
      insert into public.product_categories (product_id, category_id) values (pid, c_box);
      n := n + 1;
    end loop;
  end loop;
  if n <> 9 then raise exception 'expected 9 boxes, created %', n; end if;

  -- every item starts with 100 in stock, like the rest of the menu
  update public.inventory set quantity = 100
   where variant_id in (select v.id from public.product_variants v join public.products p on p.id = v.product_id where p.is_component or p.slug like '%-box');
end $$;
