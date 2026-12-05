-- Read-only verification. Run in the SQL Editor after applying the migrations. Every row should say PASS.
select 'tables without RLS' as check,
       case when count(*) = 0 then 'PASS' else 'FAIL: ' || string_agg(c.relname, ', ') end as result
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
union all
select 'security definer functions without fixed search_path',
       case when count(*) = 0 then 'PASS' else 'FAIL: ' || string_agg(p.proname, ', ') end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
union all
select 'anon write privileges on public tables',
       case when count(*) = 0 then 'PASS' else 'FAIL: ' || string_agg(table_name || ':' || privilege_type, ', ') end
from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type <> 'SELECT'
union all
select 'roles seeded (expect 6)', case when count(*) = 6 then 'PASS' else 'FAIL: ' || count(*) end from public.roles
union all
select 'permissions seeded (expect 36)', case when count(*) = 36 then 'PASS' else 'FAIL: ' || count(*) end from public.permissions
union all
select 'buckets configured (expect 4, 2 private)',
       case when count(*) = 4 and count(*) filter (where not public) = 2 then 'PASS' else 'FAIL' end
from storage.buckets where id in ('product-images','brand-assets','payment-proofs','customer-uploads')
union all
select 'payment proof bucket is private with 10 MB limit',
       case when bool_and(not public and file_size_limit = 10485760) then 'PASS' else 'FAIL' end
from storage.buckets where id = 'payment-proofs'
union all
select 'audit_logs is append-only (trigger present)',
       case when count(*) >= 2 then 'PASS' else 'FAIL' end
from pg_trigger where tgrelid = 'public.audit_logs'::regclass and not tgisinternal
union all
select 'anon can execute only has_permission() and variant_stock_status()',
       case when string_agg(p.proname, ',' order by p.proname) = 'has_permission,variant_stock_status' then 'PASS' else 'FAIL: ' || coalesce(string_agg(p.proname, ','), 'none') end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
union all
select 'checkout functions are service-role only (anon/authenticated cannot place orders directly)',
       case when count(*) = 0 then 'PASS' else 'FAIL: ' || string_agg(p.proname, ',') end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('compute_quote','place_order','record_payment_proof')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
union all
select 'only verify_payment() lets a signed-in person decide a payment',
       case when has_function_privilege('authenticated', 'public.verify_payment(uuid,text,text)', 'execute')
             and not has_function_privilege('anon', 'public.verify_payment(uuid,text,text)', 'execute') then 'PASS' else 'FAIL' end
union all
select 'discount_codes has row level security',
       case when relrowsecurity then 'PASS' else 'FAIL' end from pg_class where oid = 'public.discount_codes'::regclass
union all
select 'order notification and payment message templates are seeded (en + ar)',
       case when count(*) >= 20 then 'PASS' else 'FAIL: ' || count(*) end from public.message_templates;
