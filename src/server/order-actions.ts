"use server";
import { randomUUID } from "node:crypto";
import { detectImage, MAX_PROOF_BYTES } from "@/lib/checkout/proof-file";
import { ORDER_NUMBER_RE, verifyOrderToken } from "@/lib/checkout/token";
import { createAdminClient } from "@/server/supabase-admin";
import { noteUploadFailure } from "@/server/upload-failures";
import { kickNotifications } from "@/server/whatsapp/kick";

export type UploadResult = { ok: true } | { ok: false; error: "invalid" | "too_large" | "bad_type" | "not_accepted" | "duplicate" | "server" };

/** Customer uploads an InstaPay transfer screenshot. This only moves the order to "awaiting verification": it never confirms or marks anything paid. */
export async function uploadProofAction(formData: FormData): Promise<UploadResult> {
  const number = String(formData.get("number") ?? "");
  const token = String(formData.get("token") ?? "");
  const file = formData.get("file");
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret || !ORDER_NUMBER_RE.test(number) || !(await verifyOrderToken(number, token, secret)) || !(file instanceof File)) return { ok: false, error: "invalid" };
  if (file.size === 0) return { ok: false, error: "invalid" };
  if (file.size > MAX_PROOF_BYTES) return { ok: false, error: "too_large" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectImage(bytes);
  if (!kind) return { ok: false, error: "bad_type" };

  const db = createAdminClient();
  const { data: order } = await db.from("orders").select("id, status, payment_method").eq("order_number", number).maybeSingle();
  if (!order) return { ok: false, error: "invalid" };
  if (order.payment_method !== "INSTAPAY" || order.status !== "AWAITING_PAYMENT") return { ok: false, error: "not_accepted" };

  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const path = `${order.id}/${randomUUID()}.${kind.ext}`;
  const up = await db.storage.from("payment-proofs").upload(path, bytes, { contentType: kind.mime, upsert: false });
  if (up.error) {
    await noteUploadFailure(db, "payment-proofs", "website", up.error.message, bytes.length);
    return { ok: false, error: "server" };
  }

  const { error } = await db.rpc("record_payment_proof", { p_order: order.id, p_source: "WEBSITE", p_path: path, p_mime: kind.mime, p_size: bytes.length, p_sha256: sha, p_whatsapp_from: null });
  if (error) {
    await db.storage.from("payment-proofs").remove([path]);       // never leave an orphan file behind
    if (/duplicate|unique/i.test(error.message)) return { ok: false, error: "duplicate" };
    if (error.message.includes("PROOF_NOT_ACCEPTED")) return { ok: false, error: "not_accepted" };
    return { ok: false, error: "server" };
  }
  kickNotifications();
  return { ok: true };
}
