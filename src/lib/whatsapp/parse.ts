/** Turns the nested WhatsApp Cloud API webhook body into flat, validated events. Unknown shapes are ignored, never thrown on. */
export type InboundMessage = {
  id: string; from: string; name: string | null; type: string; timestamp: number;
  text: string | null; mediaId: string | null; mime: string | null; caption: string | null;
};
export type StatusUpdate = { id: string; status: "sent" | "delivered" | "read" | "failed"; recipient: string; timestamp: number; error: string | null };
export type ParsedWebhook = { messages: InboundMessage[]; statuses: StatusUpdate[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function parseWebhook(body: unknown, expectedPhoneNumberId?: string | null): ParsedWebhook {
  const out: ParsedWebhook = { messages: [], statuses: [] };
  if (!isObj(body) || body.object !== "whatsapp_business_account") return out;
  for (const entry of arr(body.entry)) {
    if (!isObj(entry)) continue;
    for (const change of arr(entry.changes)) {
      if (!isObj(change) || change.field !== "messages" || !isObj(change.value)) continue;
      const v = change.value;
      const pid = isObj(v.metadata) ? str(v.metadata.phone_number_id) : null;
      if (expectedPhoneNumberId && pid && pid !== expectedPhoneNumberId) continue;       // an event for some other number
      const names = new Map<string, string>();
      for (const c of arr(v.contacts)) if (isObj(c) && str(c.wa_id)) names.set(String(c.wa_id), isObj(c.profile) ? str(c.profile.name) ?? "" : "");
      for (const m of arr(v.messages)) {
        if (!isObj(m)) continue;
        const id = str(m.id); const from = str(m.from); const type = str(m.type) ?? "unknown";
        if (!id || !from || !/^\d{6,20}$/.test(from)) continue;
        const media = isObj(m[type]) ? (m[type] as Obj) : null;
        let text: string | null = null; let caption: string | null = null;
        if (type === "text" && media) text = str(media.body);
        else if (type === "button" && media) text = str(media.text);
        else if (type === "interactive" && media) { const r = isObj(media.button_reply) ? media.button_reply : isObj(media.list_reply) ? media.list_reply : null; text = r ? str(r.title) : null; }
        else if (media) caption = str(media.caption);
        out.messages.push({
          id, from, type, name: names.get(from) || null, timestamp: Number(m.timestamp) || 0,
          text: text ? text.slice(0, 4096) : null,
          mediaId: ["image", "document", "audio", "video", "sticker"].includes(type) && media ? str(media.id) : null,
          mime: media ? str(media.mime_type) : null, caption: caption ? caption.slice(0, 1024) : null,
        });
      }
      for (const s of arr(v.statuses)) {
        if (!isObj(s)) continue;
        const id = str(s.id); const st = str(s.status);
        if (!id || !st || !["sent", "delivered", "read", "failed"].includes(st)) continue;
        const e = arr(s.errors)[0];
        out.statuses.push({ id, status: st as StatusUpdate["status"], recipient: str(s.recipient_id) ?? "", timestamp: Number(s.timestamp) || 0, error: isObj(e) ? [e.code, e.title, e.message].filter(Boolean).join(" ").slice(0, 300) || "failed" : null });
      }
    }
  }
  return out;
}
