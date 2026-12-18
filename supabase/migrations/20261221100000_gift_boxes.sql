-- Marks a product as a filling choice inside a gift box (see supabase/seed_gift_boxes.sql). Such products are never listed, searched,
-- put in the sitemap or sold on their own. ADDITIVE ONLY: one new column with a default, nothing else changes.
alter table public.products add column is_component boolean not null default false;
