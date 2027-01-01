-- Three mix boxes, one per shape (Mix Hearts / Mix Roses / Mix Squares), in place of the "Mix Box" that held every shape.
-- Run once after supabase/seed_mix_box.sql, and after the photos in public/img are live. Running it again changes nothing.
--
-- It reads and writes the catalog only. Orders are never touched: an order line keeps its own copy of the name, price and chosen pieces.
-- The 48 hidden choices stay the same products; each one only moves from the shared "Mix box choice" group to the group of its shape.
-- The old box is stopped, not deleted. To bring it back: Admin > Catalog > Mix Box > Start (it still accepts all three groups).

do $$
declare
  old_box public.products; old_v public.product_variants; pid uuid; vid uuid; g uuid; b record; n int; groups uuid[] := '{}';
begin
  if exists (select 1 from public.products where slug = 'mix-hearts-box') then return; end if;
  select * into old_box from public.products where slug = 'mix-box';
  if not found then raise exception 'mix-box not found: run seed_mix_box.sql first'; end if;
  select * into strict old_v from public.product_variants where product_id = old_box.id and is_active;

  for b in select * from (values
      ('hearts',  '4b0c6a52-7a0e-4f39-9d53-5a1f0c7e2a11'::uuid, '1e7a5b60-2d14-4c8b-9a3f-0b6c4d2e8f11', 17, 'Hearts', 'hearts', 'هيرتز', 'قلوب'),
      ('roses',   '8d2f1b9e-3c47-4a86-b1de-62e90f5b7c22'::uuid, '2f8b6c71-3e25-4d9c-8b40-1c7d5e3f9a22', 18, 'Roses', 'roses', 'روزز', 'ورد'),
      ('squares', 'c65e07d4-91ab-4d20-8f7c-17b3d8a4ee33'::uuid, '3a9c7d82-4f36-4ead-9c51-2d8e6f40ab33', 19, 'Squares', 'squares', 'سكويرز', 'مربعات')
    ) as t(k, id, img, ord, en, en_l, ar, ar_shape) loop
    insert into public.product_options (kind, name_en, name_ar, display_order)
      values ('SHAPE', 'Mix ' || b.en_l || ' choice', 'خيارات ميكس ' || b.ar, 76 + b.ord) returning id into g;
    groups := groups || g;
    update public.products set shape_id = g where is_component and slug ~ ('^mix-' || b.k || '-(milk|dark|white)-');
    get diagnostics n = row_count;
    if n <> 16 then raise exception 'expected 16 % choices, found %', b.k, n; end if;

    insert into public.products (id, slug, status, display_order, pieces, shape_id, mix_shape_ids, is_featured, is_best_seller)
      values (b.id, 'mix-' || b.k || '-box', 'ACTIVE', b.ord, old_box.pieces, (select id from public.product_options where kind = 'SHAPE' and name_en = b.en), array[g], old_box.is_featured, old_box.is_best_seller) returning id into pid;
    insert into public.product_translations (product_id, locale, name, description) values
      (pid, 'en', 'Mix ' || b.en, 'Twelve chocolate ' || b.en_l || ' in one box. Mix milk, dark and white chocolate, and choose the filling of every piece.'),
      (pid, 'ar', 'ميكس ' || b.ar, 'اثنتا عشرة قطعة شوكولاتة على شكل ' || b.ar_shape || ' في علبة واحدة. اخلط الميلك والدارك والوايت، واختر حشوة كل قطعة بنفسك.');
    -- same size, price and cost as the box it replaces
    insert into public.product_variants (product_id, sku, label_en, label_ar, price, sale_price)
      values (pid, 'MD-BOX-MIX-' || upper(b.k), old_v.label_en, old_v.label_ar, old_v.price, old_v.sale_price) returning id into vid;
    insert into public.variant_costs (variant_id, cost) select vid, cost from public.variant_costs where variant_id = old_v.id;
    update public.inventory set quantity = 100 where variant_id = vid;      -- like the other boxes, not a real count
    insert into public.product_categories (product_id, category_id) select pid, category_id from public.product_categories where product_id = old_box.id;
    insert into public.product_images (product_id, storage_path, alt_en, alt_ar, is_primary)
      values (pid, pid || '/' || b.img || '.webp', 'Mix ' || b.en, 'ميكس ' || b.ar, true);
  end loop;

  update public.products set status = 'INACTIVE', mix_shape_ids = mix_shape_ids || groups where id = old_box.id;
end $$;
