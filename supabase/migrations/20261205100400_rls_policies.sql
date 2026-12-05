-- Milestone 2.5: Row Level Security + explicit grants. Default = deny. service_role bypasses RLS (server-only key).
-- Policies call has_permission() through (select ...) so Postgres evaluates it once per statement.

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------- Public storefront data (anon + authenticated) ----------
grant select on public.categories, public.category_translations, public.products, public.product_translations,
  public.product_categories, public.product_variants, public.product_images, public.delivery_zones,
  public.business_settings, public.website_content to anon, authenticated;

create policy categories_read on public.categories for select to anon, authenticated
  using (is_active or (select public.has_permission('catalog.view')));
create policy category_tr_read on public.category_translations for select to anon, authenticated
  using (exists (select 1 from public.categories c where c.id = category_id));
create policy products_read on public.products for select to anon, authenticated
  using (status = 'ACTIVE' or (select public.has_permission('catalog.view')));
create policy product_tr_read on public.product_translations for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy product_cat_read on public.product_categories for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy product_img_read on public.product_images for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id));
create policy variants_read on public.product_variants for select to anon, authenticated
  using ((is_active and exists (select 1 from public.products p where p.id = product_id)) or (select public.has_permission('catalog.view')));
create policy zones_read on public.delivery_zones for select to anon, authenticated
  using (is_active or (select public.has_permission('delivery.manage')));
create policy settings_read on public.business_settings for select to anon, authenticated
  using (is_public
    or (not is_sensitive and (select public.has_permission('settings.view')))
    or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))));
create policy content_read on public.website_content for select to anon, authenticated
  using (is_active or (select public.has_permission('content.manage')));

-- catalog writes
grant insert, update, delete on public.categories, public.category_translations, public.products, public.product_translations,
  public.product_categories, public.product_variants, public.product_images to authenticated;
do $$ declare t text; begin
  foreach t in array array['categories','category_translations','products','product_translations','product_categories','product_variants','product_images'] loop
    execute format($f$create policy %I on public.%I for all to authenticated
      using ((select public.has_permission('catalog.manage'))) with check ((select public.has_permission('catalog.manage')))$f$, t || '_write', t);
  end loop;
end $$;
grant insert, update, delete on public.delivery_zones to authenticated;
create policy zones_write on public.delivery_zones for all to authenticated
  using ((select public.has_permission('delivery.manage'))) with check ((select public.has_permission('delivery.manage')));
grant insert, update on public.website_content to authenticated;
grant delete on public.website_content to authenticated;
create policy content_write on public.website_content for all to authenticated
  using ((select public.has_permission('content.manage'))) with check ((select public.has_permission('content.manage')));
grant insert, update on public.business_settings to authenticated;
create policy settings_insert on public.business_settings for insert to authenticated
  with check ((not is_sensitive and (select public.has_permission('settings.manage'))) or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))));
create policy settings_update on public.business_settings for update to authenticated
  using ((not is_sensitive and (select public.has_permission('settings.manage'))) or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))))
  with check ((not is_sensitive and (select public.has_permission('settings.manage'))) or (is_sensitive and (select public.has_permission('settings.manage_sensitive'))));

-- ---------- Identity / RBAC ----------
grant select on public.roles, public.permissions, public.role_permissions, public.profiles, public.user_roles to authenticated;
create policy roles_read on public.roles for select to authenticated using ((select public.is_staff()));
create policy permissions_read on public.permissions for select to authenticated using ((select public.is_staff()));
create policy role_perm_read on public.role_permissions for select to authenticated using ((select public.is_staff()));
grant insert, delete on public.role_permissions to authenticated;
create policy role_perm_write on public.role_permissions for insert to authenticated with check ((select public.is_super_admin()));
create policy role_perm_delete on public.role_permissions for delete to authenticated using ((select public.is_super_admin()));
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('staff.manage')) or (select public.has_permission('audit.view')));
grant update (full_name, phone, locale, is_active) on public.profiles to authenticated;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('staff.manage')))
  with check (id = (select auth.uid()) or (select public.has_permission('staff.manage')));
create policy user_roles_read on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('staff.manage')));
grant insert, delete on public.user_roles to authenticated;
create policy user_roles_insert on public.user_roles for insert to authenticated with check ((select public.has_permission('staff.manage')));
create policy user_roles_delete on public.user_roles for delete to authenticated using ((select public.has_permission('staff.manage')));

-- ---------- Customers / carts ----------
grant select on public.customers, public.customer_addresses, public.customer_notes to authenticated;
grant insert, update on public.customers to authenticated;
grant insert, update, delete on public.customer_addresses to authenticated;
grant insert on public.customer_notes to authenticated;
create policy customers_read on public.customers for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('customers.view')));
create policy customers_insert on public.customers for insert to authenticated with check ((select public.has_permission('customers.manage')));
create policy customers_update on public.customers for update to authenticated
  using ((select public.has_permission('customers.manage'))) with check ((select public.has_permission('customers.manage')));
create policy addr_read on public.customer_addresses for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('customers.view')));
create policy addr_write on public.customer_addresses for all to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('customers.manage')))
  with check (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('customers.manage')));
create policy cnotes_read on public.customer_notes for select to authenticated using ((select public.has_permission('customers.view')));
create policy cnotes_insert on public.customer_notes for insert to authenticated
  with check ((select public.has_permission('customers.manage')) and created_by = (select auth.uid()));

grant select, insert, update, delete on public.carts, public.cart_items to authenticated;
create policy carts_own on public.carts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy cart_items_own on public.cart_items for all to authenticated
  using (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.carts c where c.id = cart_id and c.user_id = (select auth.uid())));

-- ---------- Inventory (read-only; changes only via adjust_stock) ----------
grant select on public.inventory, public.inventory_movements to authenticated;
create policy inventory_read on public.inventory for select to authenticated using ((select public.has_permission('inventory.view')));
create policy movements_read on public.inventory_movements for select to authenticated using ((select public.has_permission('inventory.view')));

-- ---------- Orders & payments ----------
grant select on public.orders, public.order_items, public.order_status_history, public.order_notes, public.payments,
  public.payment_proofs, public.payment_verification_logs, public.cancellation_reasons to authenticated;
create policy orders_read on public.orders for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid()))
         or (select public.has_permission('orders.view')) or (select public.has_permission('payments.view')));
grant update (status, payment_status, cancellation_reason_code, cancellation_reason, address_line, address_details) on public.orders to authenticated;
create policy orders_update on public.orders for update to authenticated
  using ((select public.has_permission('orders.update_status')) or (select public.has_permission('payments.verify'))
         or (select public.has_permission('orders.cancel')) or (select public.has_permission('payments.refund_record')))
  with check ((select public.has_permission('orders.update_status')) or (select public.has_permission('payments.verify'))
         or (select public.has_permission('orders.cancel')) or (select public.has_permission('payments.refund_record')));
create policy order_items_read on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));
create policy history_read on public.order_status_history for select to authenticated using ((select public.has_permission('orders.view')));
grant insert on public.order_notes to authenticated;
create policy onotes_read on public.order_notes for select to authenticated using ((select public.has_permission('orders.view')));
create policy onotes_insert on public.order_notes for insert to authenticated
  with check ((select public.has_permission('orders.view')) and created_by = (select auth.uid()));
grant insert on public.payments to authenticated;
create policy payments_read on public.payments for select to authenticated using ((select public.has_permission('payments.view')));
create policy payments_insert on public.payments for insert to authenticated
  with check (((select public.has_permission('payments.verify')) or (select public.has_permission('payments.refund_record'))) and recorded_by = (select auth.uid()));
grant insert on public.payment_proofs to authenticated;
grant update (status, order_id, reviewed_by, reviewed_at, rejection_reason, review_notes) on public.payment_proofs to authenticated;
create policy proofs_read on public.payment_proofs for select to authenticated using ((select public.has_permission('payments.view')));
create policy proofs_insert on public.payment_proofs for insert to authenticated
  with check ((select public.has_permission('payments.verify')) and source = 'ADMIN');
create policy proofs_update on public.payment_proofs for update to authenticated
  using ((select public.has_permission('payments.verify'))) with check ((select public.has_permission('payments.verify')));
grant insert on public.payment_verification_logs to authenticated;
create policy pvl_read on public.payment_verification_logs for select to authenticated using ((select public.has_permission('payments.view')));
create policy pvl_insert on public.payment_verification_logs for insert to authenticated
  with check ((select public.has_permission('payments.verify')) and performed_by = (select auth.uid()));
grant insert, update, delete on public.cancellation_reasons to authenticated;
create policy reasons_read on public.cancellation_reasons for select to authenticated using ((select public.is_staff()));
create policy reasons_write on public.cancellation_reasons for all to authenticated
  using ((select public.has_permission('settings.manage'))) with check ((select public.has_permission('settings.manage')));
-- order_access_tokens, whatsapp_webhook_events: RLS on, no policy, no grant => service role only.

-- ---------- Loyalty ----------
grant select on public.loyalty_accounts, public.loyalty_transactions to authenticated;
create policy loyalty_acc_read on public.loyalty_accounts for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('loyalty.view')));
create policy loyalty_tx_read on public.loyalty_transactions for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id and c.user_id = (select auth.uid())) or (select public.has_permission('loyalty.view')));

-- ---------- WhatsApp / notifications ----------
grant select on public.whatsapp_conversations, public.whatsapp_messages, public.message_templates, public.notifications to authenticated;
grant update (bot_paused, assigned_to) on public.whatsapp_conversations to authenticated;
create policy wa_conv_read on public.whatsapp_conversations for select to authenticated using ((select public.has_permission('whatsapp.view')));
create policy wa_conv_update on public.whatsapp_conversations for update to authenticated
  using ((select public.has_permission('whatsapp.reply'))) with check ((select public.has_permission('whatsapp.reply')));
create policy wa_msg_read on public.whatsapp_messages for select to authenticated using ((select public.has_permission('whatsapp.view')));
grant insert, update, delete on public.message_templates to authenticated;
create policy templates_read on public.message_templates for select to authenticated
  using ((select public.has_permission('whatsapp.view')) or (select public.has_permission('notifications.manage')));
create policy templates_write on public.message_templates for all to authenticated
  using ((select public.has_permission('notifications.manage')) or (select public.has_permission('whatsapp.manage')))
  with check ((select public.has_permission('notifications.manage')) or (select public.has_permission('whatsapp.manage')));
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_permission('orders.view')));

-- ---------- Storage governance ----------
grant select on public.storage_file_records, public.storage_retention_rules, public.storage_deletion_logs, public.cleanup_runs to authenticated;
grant update (exclude_from_cleanup) on public.storage_file_records to authenticated;
grant update (enabled, retention_days, updated_by) on public.storage_retention_rules to authenticated;
create policy files_read on public.storage_file_records for select to authenticated using ((select public.has_permission('storage.view')));
create policy files_update on public.storage_file_records for update to authenticated
  using ((select public.has_permission('storage.configure'))) with check ((select public.has_permission('storage.configure')));
create policy retention_read on public.storage_retention_rules for select to authenticated using ((select public.has_permission('storage.view')));
create policy retention_update on public.storage_retention_rules for update to authenticated
  using ((select public.has_permission('storage.configure'))) with check ((select public.has_permission('storage.configure')));
create policy deletions_read on public.storage_deletion_logs for select to authenticated using ((select public.has_permission('storage.view')));
create policy runs_read on public.cleanup_runs for select to authenticated using ((select public.has_permission('storage.view')));

-- ---------- Audit ----------
grant select on public.audit_logs to authenticated;
create policy audit_read on public.audit_logs for select to authenticated using ((select public.has_permission('audit.view')));

-- ---------- Function privileges (explicit; do not rely on default privileges) ----------
-- PostgreSQL grants EXECUTE to PUBLIC by default. Revoke it everywhere, then grant back only what is needed.
-- Trigger functions need no EXECUTE grant (checked at CREATE TRIGGER time, not when the trigger fires).
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;
-- anon/authenticated evaluate RLS policies that call has_permission(); it returns false for anon.
grant execute on function public.has_permission(text) to anon, authenticated, service_role;
grant execute on function public.is_staff(), public.is_super_admin(), public.my_permissions(), public.is_trusted_context() to authenticated, service_role;
grant execute on function public.adjust_stock(uuid, int, text, text, uuid) to authenticated, service_role;
