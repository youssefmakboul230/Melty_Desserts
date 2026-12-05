-- Run ONCE in the Supabase SQL Editor after the migrations, to create your first Super Admin.
-- 1) Dashboard > Authentication > Users > "Add user" (tick "Auto Confirm User"), using YOUR email and a strong password.
-- 2) Replace the email below with that same email, then run this script.
-- Only a super admin can grant roles afterwards (enforced by database triggers), so this is the one-time bootstrap.
insert into public.user_roles (user_id, role_id)
select u.id, r.id
from auth.users u, public.roles r
where u.email = 'REPLACE_WITH_YOUR_EMAIL@example.com' and r.key = 'super_admin'
on conflict do nothing;

select u.email, r.key as role from public.user_roles ur
join auth.users u on u.id = ur.user_id join public.roles r on r.id = ur.role_id;
