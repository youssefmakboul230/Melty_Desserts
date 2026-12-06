-- DEMO delivery zones and a demo discount code so checkout can be tried end to end. Remove before launch (see remove_demo_data.sql).
-- Names carry "(Demo)" so they are never mistaken for real zones. Replace them with your real areas and fees in Admin → Delivery zones.
insert into public.delivery_zones (name_en, name_ar, fee, free_delivery_threshold, est_minutes_min, est_minutes_max, display_order)
select v.* from (values
  ('Cairo (Demo)', 'القاهرة (تجريبي)', 40::numeric, null::numeric, 60, 120, 1),
  ('Giza (Demo)', 'الجيزة (تجريبي)', 50::numeric, null::numeric, 90, 150, 2),
  ('Alexandria (Demo)', 'الإسكندرية (تجريبي)', 80::numeric, null::numeric, 180, 300, 3)
) as v(name_en, name_ar, fee, free_delivery_threshold, est_minutes_min, est_minutes_max, display_order)
where not exists (select 1 from public.delivery_zones where name_en like '%(Demo)');

insert into public.discount_codes (code, kind, value, max_discount, min_subtotal)
values ('DEMO10', 'PERCENT', 10, 100, 0)
on conflict (code) do nothing;
