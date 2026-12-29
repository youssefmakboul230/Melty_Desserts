-- Delivery areas are grouped by governorate: the customer picks Cairo or Giza first, then an area inside it.
-- The fee stays on the area. distance_km is a note for the shop (road distance used to choose the fee); prices never read it.
alter table public.delivery_zones
  add column if not exists governorate text check (governorate is null or governorate in ('CAIRO', 'GIZA')),
  add column if not exists distance_km numeric(6,1) check (distance_km is null or distance_km >= 0);
