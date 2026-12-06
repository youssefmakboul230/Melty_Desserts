# Connecting WhatsApp (one-time setup)

You need a Meta developer account, a WhatsApp Business Account and a phone number that is not already used in the normal WhatsApp app.

1. **Meta for Developers > Create app > Business > add the WhatsApp product.** In *WhatsApp > API Setup* copy the **Phone number ID** and create a **permanent access token** (System User in Business Settings, permission `whatsapp_business_messaging`). In *App settings > Basic* copy the **App secret**.
2. Choose any long random string as the **verify token**.
3. In Cloudflare (Workers > melty-desserts > Settings > Variables and secrets) add these as **secrets**:
   - `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`
   - `CRON_SECRET` (any long random string; enables the every-2-minutes retry job)
   - optional `WHATSAPP_API_VERSION` (default `v21.0`)
4. In Meta: *WhatsApp > Configuration > Webhook*: Callback URL `https://<your-site>/api/whatsapp/webhook`, Verify token = the value from step 2, then subscribe to the **messages** field.
5. **Templates** (needed for customers who have not written to you in the last 24 hours): in WhatsApp Manager > Message templates create one *Utility* template per message in Admin > WhatsApp > Message texts (cod_confirmed, order_created, instapay_proof_received, payment_verified, proof_rejected, order_preparing, order_ready, order_out_for_delivery, order_delivered, order_cancelled), in Arabic and English. Use the text shown under "Text to give Meta" (it already has `{{1}}`, `{{2}}`). When Meta approves a template, type its name into the matching box in Admin and save.
6. Check Admin > WhatsApp: all three status chips should be green. Place a test order with your own number.

Until step 3 is done nothing is sent or received and nothing breaks: messages simply wait in the queue (and are skipped after 48 hours).
