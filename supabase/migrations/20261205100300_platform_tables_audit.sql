-- Milestone 2.4: loyalty, WhatsApp, notifications, storage governance, settings, content, audit log.

create table public.loyalty_accounts (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  balance int not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
create table public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  type text not null check (type in ('EARN','REDEEM','REVERSE_EARN','REVERSE_REDEEM','ADJUST')),
  points int not null check (points <> 0),
  balance_after int not null check (balance_after >= 0),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index loyalty_tx_customer_idx on public.loyalty_transactions(customer_id, created_at desc);
create unique index loyalty_one_per_order_type on public.loyalty_transactions(order_id, type) where order_id is not null;  -- no duplicate issuance
create trigger loyalty_tx_immutable before update or delete on public.loyalty_transactions for each row execute function public.block_mutation();

create table public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  wa_id text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  display_name text,
  bot_paused boolean not null default false,          -- true = human took over; automation must stay silent
  assigned_to uuid references public.profiles(id) on delete set null,
  last_inbound_at timestamptz,                        -- drives the 24h customer-service window
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
  wa_message_id text unique,
  direction text not null check (direction in ('IN','OUT')),
  msg_type text not null,
  body text,
  media_id text,
  media_mime text,
  storage_bucket text,
  storage_path text,
  status text not null default 'RECEIVED' check (status in ('RECEIVED','SENT','DELIVERED','READ','FAILED')),
  status_updated_at timestamptz,
  order_id uuid references public.orders(id) on delete set null,
  error text,
  created_at timestamptz not null default now()
);
create index whatsapp_messages_conv_idx on public.whatsapp_messages(conversation_id, created_at);
create index whatsapp_messages_order_idx on public.whatsapp_messages(order_id);
create table public.whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,                     -- message id / status id: duplicate deliveries are rejected here
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text
);
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  locale text not null check (locale in ('en','ar')),
  body text not null,
  wa_template_name text,                              -- name of the Meta-approved template, when required
  is_active boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (key, locale)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  user_id uuid references public.profiles(id) on delete cascade,     -- staff in-app notification target
  channel text not null check (channel in ('WHATSAPP','WEBSITE')),
  template_key text not null,
  locale text not null default 'en',
  payload jsonb not null default '{}',
  status text not null default 'PENDING' check (status in ('PENDING','SENT','FAILED','SKIPPED')),
  attempts int not null default 0,
  last_error text,
  whatsapp_message_id uuid references public.whatsapp_messages(id) on delete set null,
  dedupe_key text unique,                             -- e.g. "<order_id>:cod_confirmed" => never notify twice
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notifications_pending_idx on public.notifications(created_at) where status in ('PENDING','FAILED');
create index notifications_order_idx on public.notifications(order_id);

create table public.storage_file_records (
  id uuid primary key default gen_random_uuid(),
  bucket text not null,
  path text not null,
  category text not null check (category in ('product_image','customer_upload','payment_proof','brand_asset','other')),
  size_bytes bigint not null check (size_bytes >= 0),
  mime_type text,
  sha256 text,
  order_id uuid references public.orders(id) on delete set null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  exclude_from_cleanup boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (bucket, path)
);
create index storage_files_category_idx on public.storage_file_records(category, created_at) where deleted_at is null;
create table public.storage_retention_rules (
  category text primary key check (category in ('customer_upload','payment_proof','other')),
  enabled boolean not null default false,
  retention_days int not null check (retention_days > 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.cleanup_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('FILES','DATABASE')),
  trigger_source text not null check (trigger_source in ('MANUAL','SCHEDULED')),
  dry_run boolean not null default false,
  status text not null default 'RUNNING' check (status in ('RUNNING','SUCCEEDED','FAILED')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  triggered_by uuid references public.profiles(id) on delete set null,
  files_deleted int not null default 0,
  bytes_freed bigint not null default 0,
  rows_affected int not null default 0,
  details jsonb,
  error text
);
create table public.storage_deletion_logs (
  id uuid primary key default gen_random_uuid(),
  bucket text not null,
  path text not null,
  category text,
  size_bytes bigint,
  order_id uuid,
  method text not null check (method in ('MANUAL','BULK','RETENTION')),
  reason text,
  deleted_by uuid references public.profiles(id) on delete set null,
  run_id uuid references public.cleanup_runs(id) on delete set null,
  deleted_at timestamptz not null default now()
);
create trigger storage_deletion_logs_immutable before update or delete on public.storage_deletion_logs for each row execute function public.block_mutation();

create table public.business_settings (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  value jsonb not null,
  is_public boolean not null default false,
  is_sensitive boolean not null default false,
  description text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (not (is_public and is_sensitive))
);
create table public.website_content (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_.-]+$'),
  content jsonb not null default '{}',
  is_active boolean not null default true,
  display_order int not null default 0,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Audit log: insert-only, enforced by trigger even against privileged roles.
create table public.audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id text,
  old_data jsonb,
  new_data jsonb
);
create index audit_logs_created_idx on public.audit_logs(created_at desc);
create index audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);
create index audit_logs_actor_idx on public.audit_logs(actor_id);
create trigger audit_logs_immutable before update or delete on public.audit_logs for each row execute function public.block_mutation();
create function public.block_truncate() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'TRUNCATE on % is not allowed', tg_table_name using errcode = '42501'; end $$;
create trigger audit_logs_no_truncate before truncate on public.audit_logs for each statement execute function public.block_truncate();

create function public.audit_row_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text := coalesce(tg_argv[0], 'id'); rec jsonb;
begin
  rec := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, old_data, new_data)
  values (auth.uid(), auth.role(), tg_op, tg_table_name, rec ->> k,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return null;
end $$;

create trigger audit_orders after insert or update on public.orders for each row execute function public.audit_row_change();
create trigger audit_payments after insert or update or delete on public.payments for each row execute function public.audit_row_change();
create trigger audit_payment_proofs after insert or update or delete on public.payment_proofs for each row execute function public.audit_row_change();
create trigger audit_verification after insert on public.payment_verification_logs for each row execute function public.audit_row_change();
create trigger audit_products after insert or update or delete on public.products for each row execute function public.audit_row_change();
create trigger audit_variants after insert or update or delete on public.product_variants for each row execute function public.audit_row_change();
create trigger audit_categories after insert or update or delete on public.categories for each row execute function public.audit_row_change();
create trigger audit_zones after insert or update or delete on public.delivery_zones for each row execute function public.audit_row_change();
create trigger audit_customers after insert or update or delete on public.customers for each row execute function public.audit_row_change();
create trigger audit_settings after insert or update or delete on public.business_settings for each row execute function public.audit_row_change('key');
create trigger audit_content after insert or update or delete on public.website_content for each row execute function public.audit_row_change();
create trigger audit_user_roles after insert or delete on public.user_roles for each row execute function public.audit_row_change('user_id');
create trigger audit_role_permissions after insert or delete on public.role_permissions for each row execute function public.audit_row_change('role_id');
create trigger audit_profiles after update on public.profiles for each row execute function public.audit_row_change();
create trigger audit_templates after insert or update or delete on public.message_templates for each row execute function public.audit_row_change();
create trigger audit_retention after insert or update or delete on public.storage_retention_rules for each row execute function public.audit_row_change('category');
create trigger audit_deletions after insert on public.storage_deletion_logs for each row execute function public.audit_row_change();
create trigger audit_loyalty after insert on public.loyalty_transactions for each row execute function public.audit_row_change();
create trigger audit_stock after insert on public.inventory_movements for each row execute function public.audit_row_change();

create trigger templates_updated before update on public.message_templates for each row execute function public.set_updated_at();

-- System seed data (configuration defaults, not demo data)
insert into public.business_settings (key, value, is_public, is_sensitive, description) values
 ('brand', '{"name_en":"Melty Desserts","name_ar":"ميلتي ديزرتس"}', true, false, 'Brand names'),
 ('contact', '{"whatsapp_number":"","phone":"","email":"","instagram":"","facebook":"","address_en":"","address_ar":""}', true, false, 'Public contact details'),
 ('currency', '{"code":"EGP"}', true, false, 'Store currency'),
 ('store_availability', '{"open":true,"message_en":"","message_ar":""}', true, false, 'Open/closed switch'),
 ('policies', '{"returns_en":"","returns_ar":"","privacy_en":"","privacy_ar":""}', true, false, 'Public policies'),
 ('instapay', '{"link":"","account_name":"","account_handle":"","instructions_en":"","instructions_ar":""}', false, true, 'InstaPay payment details (shown only to InstaPay customers by the server)'),
 ('loyalty', '{"enabled":false,"earn_points_per_egp":1,"points_per_redemption_unit":1000,"egp_per_redemption_unit":10,"min_redeem_points":1000,"max_redeem_percent_of_order":50}', false, false, 'Loyalty rules; single source of truth'),
 ('storage_thresholds', '{"warn_percent":70,"critical_percent":85}', false, false, 'Usage warning thresholds'),
 ('notifications', '{"whatsapp_enabled":true}', false, false, 'Notification switches');

insert into public.storage_retention_rules (category, enabled, retention_days) values
 ('payment_proof', false, 90), ('customer_upload', false, 90), ('other', false, 180);

insert into public.message_templates (key, locale, body) values
 ('order_received','en','Hello {{customer_name}}! We received your Melty Desserts order {{order_number}} (total EGP {{total}}).'),
 ('order_received','ar','أهلاً {{customer_name}}! استلمنا طلبك من ميلتي ديزرتس رقم {{order_number}} (الإجمالي {{total}} جنيه).'),
 ('cod_confirmed','en','Your Melty Desserts order {{order_number}} has been confirmed! ❤️ We''re getting it ready for you. Thank you for choosing Melty Desserts.'),
 ('cod_confirmed','ar','تم تأكيد طلبك {{order_number}} من ميلتي ديزرتس! ❤️ نجهّزه لك الآن. شكراً لاختيارك ميلتي ديزرتس.'),
 ('payment_proof_received','en','We received your payment proof for order {{order_number}}. It is awaiting verification.'),
 ('payment_proof_received','ar','استلمنا إثبات الدفع لطلبك {{order_number}} وهو قيد المراجعة.'),
 ('payment_verified','en','Your payment for order {{order_number}} is verified and your order is confirmed. Thank you!'),
 ('payment_verified','ar','تم التحقق من دفعتك للطلب {{order_number}} وتم تأكيد طلبك. شكراً لك!'),
 ('payment_rejected','en','We could not verify the payment for order {{order_number}}{{reason}}. Please send a new payment screenshot.'),
 ('payment_rejected','ar','لم نتمكن من التحقق من الدفع للطلب {{order_number}}{{reason}}. من فضلك أرسل لقطة شاشة جديدة للتحويل.'),
 ('order_preparing','en','Your order {{order_number}} is now being prepared.'),
 ('order_preparing','ar','طلبك {{order_number}} قيد التجهيز الآن.'),
 ('ready_for_delivery','en','Your order {{order_number}} is ready for delivery.'),
 ('ready_for_delivery','ar','طلبك {{order_number}} جاهز للتوصيل.'),
 ('out_for_delivery','en','Your order {{order_number}} is out for delivery.'),
 ('out_for_delivery','ar','طلبك {{order_number}} في الطريق إليك.'),
 ('delivered','en','Your order {{order_number}} was delivered. Enjoy your Melty Desserts!'),
 ('delivered','ar','تم توصيل طلبك {{order_number}}. بالهناء والشفاء!'),
 ('order_cancelled','en','Hello! We''re sorry, but unfortunately your Melty Desserts order {{order_number}} has been cancelled due to {{reason}}. We apologize for the inconvenience and appreciate your understanding.'),
 ('order_cancelled','ar','مرحباً! نأسف، تم إلغاء طلبك {{order_number}} من ميلتي ديزرتس بسبب {{reason}}. نعتذر عن الإزعاج ونقدّر تفهّمك.');
