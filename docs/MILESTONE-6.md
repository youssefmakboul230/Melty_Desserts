# Milestone 6: WhatsApp Business Cloud API

## What was built
- **Webhook** `/api/whatsapp/webhook`
  - `GET`: Meta's verification handshake (verify token compared in constant time).
  - `POST`: refuses everything that is not signed by Meta (`X-Hub-Signature-256`, HMAC-SHA256 of the raw body with the app secret), caps the body at 1 MB, ignores events for other phone numbers. Returns 503 until configured, 401 for a bad signature, 500 on a processing error so Meta retries.
  - **Duplicate protection**: every message and receipt has a unique key in `whatsapp_webhook_events`; a repeated delivery is processed once. An event that crashed half-way is retried, and its message row is rolled back first so the retry starts clean.
- **Inbound handling** (`src/server/whatsapp/inbound.ts`): conversation created per customer number and linked to the customer by phone; every message is stored; delivery receipts (sent / delivered / read / failed) update the message and never move backwards.
- **Assistant** (rule-based, Arabic and English; texts are editable in Admin):
  - `1` / "where is my order" / `MD-10001`: order status, only for orders that belong to the sender's number.
  - `2` / "agent", "موظف": **human hand-off**: the assistant pauses itself for that chat, the chat is flagged "Needs a person", and from then on it stays silent while still recording everything.
  - greetings: a short menu. Anything it does not understand: flagged for staff, menu sent at most once per 10 minutes (same rule for every automatic text: no loops or spam).
- **Payment screenshots over WhatsApp**: an image from a customer with exactly one InstaPay order waiting (or with the order number in the caption) is downloaded from Meta (only from Meta hosts, max 10 MB, file type checked from the real bytes), stored in `payment-proofs`, recorded with `record_payment_proof` (order moves to "awaiting verification"), and confirmed to the customer. Nothing is auto-approved: only `payments.verify` holders confirm money. If it cannot be matched (no waiting order, two waiting orders and no number, not an image, same file twice) it is stored privately in `customer-uploads`, the chat is flagged for a person and the customer is told so.
- **Outbound notifications** (`src/server/whatsapp/outbound.ts`): the order triggers from Milestone 4 queue messages; a worker claims them (`claim_notifications`, `FOR UPDATE SKIP LOCKED`, so two workers never send the same message), renders the Arabic/English text, and sends:
  - inside the 24 h customer-service window: plain text;
  - outside it (the normal case for a new customer): the **Meta-approved template** named in Admin > WhatsApp > Message texts, with the placeholders sent as numbered parameters in order of appearance. No template name = clear failure message, not a silent drop.
  - **Retries**: temporary errors (Meta 5xx, rate limit, network) retry after 1, 5, 15, 60, 240 minutes, 5 tries total; permanent errors (bad token, rejected template, bad number) stop at once. Messages older than 48 h are skipped, never sent late. Missing phone / switched-off text = skipped with the reason.
  - Sending happens right after the event (order placed, status changed, payment verified, proof received) and a Cloudflare cron trigger (every 2 minutes) is the safety net.
- **Admin** (`/admin/whatsapp`, tile in the launcher): inbox with "Needs a person" filter, conversation view (customer images shown through short-lived signed links), reply box (needs `whatsapp.reply`, only inside the 24 h window; replying pauses the assistant), pause/resume assistant, mark handled, connection status, queue counts, list of failed messages with a retry button, and **Message texts** (edit every text, set the Meta template name, see the text to give Meta with `{{1}}`, `{{2}}` numbering).

## Security notes
- Secrets are environment secrets only (never in the repo, never in the database): `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `CRON_SECRET`. The pages show only whether each one is set.
- The processing endpoint `/api/whatsapp/process` needs `Authorization: Bearer <CRON_SECRET>` (compared in constant time; secrets are never read from the URL); without `CRON_SECRET` it is off.
- Staff can read conversations (`whatsapp.view`) and take over (`whatsapp.reply`); nobody can write or edit message rows from the browser: messages are written only by server code with the service role. The webhook-events table has no policy at all.
- Media is only fetched from Meta's hosts, so the access token is never sent anywhere else.

## To apply / set up
1. Apply `supabase/migrations/20261209100000_whatsapp.sql` (also in `supabase/all_migrations.sql`). **Not yet applied to the live project**: the migration apply was declined in this session, so Claude did not retry or work around it. Until it is applied the inbox shows no chats; the rest of the site is unaffected.
2. Meta side (steps in `docs/WHATSAPP-SETUP.md`), then add the five secrets in Cloudflare (Workers > melty-desserts > Settings > Variables and secrets).

## Tests
`npx vitest run`: library (signature incl. known vector, payload parsing, intent rules, retry/back-off, 24 h window, Cloud API client with a fake network), server logic against an in-memory database (dedupe, hand-off silence, ownership, screenshots, receipts out of order, retries, templates), route behaviour (verify handshake, signature, size, auth of the worker endpoint), and database tests (claiming, leases, back-off, stale skipping, access control). Lint, typecheck and a full OpenNext production build + `wrangler deploy --dry-run` pass.

## Known limits
- The assistant is rule-based on purpose (no paid AI service). Free-text understanding is limited to the rules above; the rest goes to a person.
- Only text and images are understood; voice notes, documents and locations are flagged for a person.
- Live sending and receiving could not be tested against real Meta (no credentials yet): everything was tested with simulated payloads and a fake Cloud API.

## Master switches (manual mode)
Admin > WhatsApp has two independent switches (`whatsapp.manage`; stored in `business_settings.whatsapp_automation`, both on by default, no migration needed):
- **Automatic replies** off: the assistant never answers; every chat waits under "Needs a person"; pictures are still saved so staff can see them, but no order changes (attach the screenshot from the order page).
- **Automatic order messages** off: nothing is sent about orders; waiting messages are dropped rather than sent later.
Replying by hand from the inbox works in both cases (inside WhatsApp's 24 hour window).
