import "server-only";
import { randomUUID } from "node:crypto";
import { detectImage } from "@/lib/checkout/proof-file";
import type { Db } from "./shared";

/**
 * A WhatsApp picture the system could not match to an order (specification 6.2): staff pick the order.
 * The picture moves to the private payment-proofs bucket and the order waits for verification; nothing is marked paid.
 * `db` must be the service client; the caller checks payments.verify first.
 */
export async function assignImageToOrder(db: Db, messageId: string, orderId: string): Promise<"ok" | "state" | "duplicate" | "failed"> {
  const { data: msg } = await db.from("whatsapp_messages").select("id, conversation_id, wa_message_id, storage_bucket, storage_path").eq("id", messageId).maybeSingle();
  if (!msg || msg.storage_bucket !== "customer-uploads" || !msg.storage_path) return "state";
  const { data: conv } = await db.from("whatsapp_conversations").select("wa_id").eq("id", msg.conversation_id).maybeSingle();
  const from = db.storage.from("customer-uploads");
  const file = await from.download(msg.storage_path as string);
  if (file.error || !file.data) return "failed";
  const bytes = new Uint8Array(await file.data.arrayBuffer());
  const kind = detectImage(bytes);
  if (!kind) return "failed";
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const path = `${orderId}/${randomUUID()}.${kind.ext}`;
  const up = await db.storage.from("payment-proofs").upload(path, bytes, { contentType: kind.mime, upsert: false });
  if (up.error) return "failed";
  const rec = await db.rpc("record_payment_proof", { p_order: orderId, p_source: "WHATSAPP", p_path: path, p_mime: kind.mime, p_size: bytes.length, p_sha256: sha, p_whatsapp_from: conv ? `+${conv.wa_id}` : null });
  if (rec.error) {
    await db.storage.from("payment-proofs").remove([path]);
    return /duplicate|unique/i.test(rec.error.message) ? "duplicate" : /PROOF_NOT_ACCEPTED|ORDER_NOT_FOUND/.test(rec.error.message) ? "state" : "failed";
  }
  await db.from("payment_proofs").update({ whatsapp_message_id: msg.wa_message_id }).eq("id", rec.data as string);
  await db.from("whatsapp_messages").update({ storage_bucket: "payment-proofs", storage_path: path, order_id: orderId }).eq("id", messageId);
  // one copy only: the record follows the file, then the unmatched copy is removed
  await db.from("storage_file_records").update({ bucket: "payment-proofs", path, category: "payment_proof", order_id: orderId }).eq("bucket", "customer-uploads").eq("path", msg.storage_path);
  await from.remove([msg.storage_path as string]);
  return "ok";
}
