-- Homepage hero product slider settings (edited from the admin dashboard in a later milestone).
-- mode: 'featured' = products flagged "featured" (falls back to best sellers, then newest); 'manual' = the exact product_ids, in order.
-- interval_seconds: time each product stays on screen (clamped to 3-10 by the site).
insert into public.website_content (key, content, is_active, display_order) values
 ('home.hero_slider', '{"mode": "featured", "product_ids": [], "interval_seconds": 4}', true, 15)
on conflict (key) do nothing;
