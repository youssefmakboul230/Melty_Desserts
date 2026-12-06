-- Milestone 6: WhatsApp Business Cloud API. Queue claiming with retries/backoff, human hand-off flag, bot message templates.
-- Customer notifications are WhatsApp messages queued by triggers (Milestone 4); this adds the worker side.

alter table public.notifications drop constraint notifications_status_check;
alter table public.notifications add constraint notifications_status_check check (status in ('PENDING','SENDING','SENT','FAILED','SKIPPED'));
alter table public.notifications add column next_attempt_at timestamptz;     -- retry back-off; null = due now
alter table public.notifications add column claimed_at timestamptz;          -- lease start while a worker is sending
drop index public.notifications_pending_idx;
create index notifications_due_idx on public.notifications(created_at) where status in ('PENDING','FAILED','SENDING');

alter table public.whatsapp_conversations add column needs_human boolean not null default false;   -- customer asked for a person
grant update (needs_human) on public.whatsapp_conversations to authenticated;
create index whatsapp_conv_recent_idx on public.whatsapp_conversations(last_message_at desc nulls last);
create index whatsapp_messages_status_idx on public.whatsapp_messages(wa_message_id) where wa_message_id is not null;

-- ---------------------------------------------------------------------------------------------------------------------
-- claim_notifications: a worker takes up to p_limit due WhatsApp notifications. FOR UPDATE SKIP LOCKED means two workers
-- (cron + the order that just happened) never take the same row. A row stuck in SENDING for 5 minutes (crashed worker) is
-- taken again. Rows older than 48 hours are skipped instead of sent: nobody wants "your order is being prepared" two days later.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.claim_notifications(p_limit int default 20) returns setof public.notifications
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_trusted_context() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notifications set status = 'SKIPPED', last_error = 'stale: older than 48 hours'
   where channel = 'WHATSAPP' and status in ('PENDING','FAILED','SENDING') and created_at < now() - interval '48 hours';
  return query
  with c as (
    select id from public.notifications
     where channel = 'WHATSAPP' and attempts < 5 and (
       (status in ('PENDING','FAILED') and coalesce(next_attempt_at, created_at) <= now())
       or (status = 'SENDING' and claimed_at < now() - interval '5 minutes'))
     order by created_at limit greatest(1, least(coalesce(p_limit, 20), 50)) for update skip locked)
  update public.notifications n set status = 'SENDING', claimed_at = now(), attempts = n.attempts + 1
    from c where n.id = c.id returning n.*;
end $$;
revoke all on function public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;

-- Messages the automation sends by itself (editable by staff in Admin > WhatsApp > Message texts).
insert into public.message_templates (key, locale, body) values
 ('bot_menu', 'en', 'Hello {name}! I''m the Melty Desserts assistant. Reply 1 to check your latest order, 2 to talk to our team. To pay by InstaPay, send the transfer screenshot here.'),
 ('bot_menu', 'ar', 'أهلاً {name}! أنا مساعد ميلتي ديزرتس. ابعت 1 لمعرفة حالة آخر طلب، أو 2 للتحدث مع فريقنا. ولو بتدفع بإنستاباي ابعت صورة التحويل هنا.'),
 ('bot_status', 'en', 'Order {order_number}: {status}.'),
 ('bot_status', 'ar', 'طلب {order_number}: {status}.'),
 ('bot_no_order', 'en', 'I could not find an order for this number yet. Please place your order on our website, or reply 2 to talk to our team.'),
 ('bot_no_order', 'ar', 'مش لاقي طلب على الرقم ده لسه. اطلب من موقعنا، أو ابعت 2 للتحدث مع فريقنا.'),
 ('bot_handoff', 'en', 'Thank you! One of our team will reply to you here very soon.'),
 ('bot_handoff', 'ar', 'شكراً لك! حد من فريقنا هيرد عليك هنا في أقرب وقت.'),
 ('bot_proof_ok', 'en', 'We received your transfer screenshot for order {order_number}. We will confirm it shortly.'),
 ('bot_proof_ok', 'ar', 'استلمنا صورة التحويل لطلب {order_number}. هنأكدها في أقرب وقت.'),
 ('bot_proof_nomatch', 'en', 'We received your image, but could not match it to an order waiting for payment. Our team will check it and reply to you.'),
 ('bot_proof_nomatch', 'ar', 'استلمنا الصورة، بس مقدرناش نربطها بطلب مستني الدفع. فريقنا هيراجعها ويرد عليك.'),
 ('bot_media_unsupported', 'en', 'Sorry, I can only read text and images here. Reply 2 to talk to our team.'),
 ('bot_media_unsupported', 'ar', 'آسفين، بقدر أقرأ النصوص والصور بس. ابعت 2 للتحدث مع فريقنا.')
on conflict (key, locale) do nothing;

-- Which messages were sent by the automation (and which text), so it never repeats itself and staff can tell bot from human.
alter table public.whatsapp_messages add column automated boolean not null default false;
alter table public.whatsapp_messages add column template_key text;
create index whatsapp_messages_bot_idx on public.whatsapp_messages(conversation_id, template_key, created_at desc) where automated;
