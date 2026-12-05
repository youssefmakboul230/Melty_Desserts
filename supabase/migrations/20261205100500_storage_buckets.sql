-- Milestone 2.6: Storage buckets and policies (Supabase Storage only; no binary data in Postgres).
-- Limits: product/brand images 25 MB, payment proofs and customer uploads 10 MB. Images are stored exactly as uploaded.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('product-images',   'product-images',   true,  26214400, array['image/jpeg','image/png','image/webp','image/avif']),
 ('brand-assets',     'brand-assets',     true,  26214400, array['image/jpeg','image/png','image/webp','image/avif']),
 ('payment-proofs',   'payment-proofs',   false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif']),
 ('customer-uploads', 'customer-uploads', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Staff catalog/brand uploads (browser upload with the staff user's own session).
create policy "staff upload product images" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (select public.has_permission('catalog.manage')));
create policy "staff update product images" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and (select public.has_permission('catalog.manage')));
create policy "staff delete product images" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (select public.has_permission('catalog.manage')));
create policy "staff upload brand assets" on storage.objects for insert to authenticated
  with check (bucket_id = 'brand-assets' and (select public.has_permission('content.manage')));
create policy "staff delete brand assets" on storage.objects for delete to authenticated
  using (bucket_id = 'brand-assets' and (select public.has_permission('content.manage')));

-- Private buckets: staff may read (to mint signed URLs). Customers/anon have no policy => no access.
-- Customer/WhatsApp uploads and ALL deletions of private files go through server code (service role)
-- that validates the file, checks permission, and writes storage_file_records / storage_deletion_logs.
create policy "payment reviewers read proofs" on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and (select public.has_permission('payments.view')));
create policy "storage admins read private files" on storage.objects for select to authenticated
  using (bucket_id in ('customer-uploads','payment-proofs') and (select public.has_permission('storage.view')));
