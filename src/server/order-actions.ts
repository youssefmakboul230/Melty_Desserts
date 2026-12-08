"use server";
import { randomUUID } from "node:crypto";
import { detectImage, MAX_PROOF_BYTES } from "@/lib/checkout/proof-file";
import { ORDER_NUMBER_RE, verifyOrderToken } from "@/lib/checkout/token";
import { allowAttempt } from "@/server/rate-limit";
import { createAdminClient } from "@/server/supabase-admin";
import { noteUploadFailure } from "@/server/upload-failures";
import { kickNotifications } from "@/server/whatsapp/kick";

/*
 * The screenshot itself goes from the browser straight to private storage (large request bodies do not survive the
 * Worker). The server hands out a one-file upload link only for an order that is waiting for payment, then reads the
 * stored file back and checks it before recording anything. A screenshot never confirms or marks anything paid.
 */
export type UploadError = "invalid" | "too_large" | "bad_type" | "not_accepted" | "duplicate" | "server";
export type UploadResult = { ok: true } | { ok: false; error: UploadError };
export type UploadTicket = { ok: true; path: string; uploadToken: string } | { ok: false; error: UploadError };

const BUCKET = "payment-proofs";
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_FILES_PER_ORDER = 6;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

async function payableOrder(number: string, token: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret || !ORDER_NUMBER_RE.test(number) || !(await verifyOrderToken(number, token, secret))) return { error: "invalid" as const };
  const db = createAdminClient();
  const { data: order } = await db.from("orders").select("id, status, payment_method").eq("order_number", number).maybeSingle();
  if (!order) return { error: "invalid" as const };
  if (order.payment_method !== "INSTAPAY" || order.status !== "AWAITING_PAYMENT") return { error: "not_accepted" as const };
  return { db, orderId: order.id as string };
}

export async function startProofUploadAction(input: { number: string; token: string; type: string; size: number }): Promise<UploadTicket> {
  const ext = EXT[String(input.type)];
  if (!ext) return { ok: false, error: "bad_type" };
  if (!Number.isInteger(input.size) || input.size <= 0) return { ok: false, error: "invalid" };
  if (input.size > MAX_PROOF_BYTES) return { ok: false, error: "too_large" };
  const found = await payableOrder(String(input.number), String(input.token));
  if ("error" in found) return { ok: false, error: found.error! };
  const { db, orderId } = found;
  if (!(await allowAttempt("proof-upload", 20, 3600))) return { ok: false, error: "server" };
  // Files that were uploaded but never accepted stay visible in Storage management; a link cannot be used to pile them up.
  const existing = await db.storage.from(BUCKET).list(orderId, { limit: MAX_FILES_PER_ORDER });
  if (existing.error || existing.data.length >= MAX_FILES_PER_ORDER) return { ok: false, error: "not_accepted" };
  const path = `${orderId}/${randomUUID()}.${ext}`;
  const signed = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (signed.error) {
    await noteUploadFailure(db, BUCKET, "website", signed.error.message, input.size);
    return { ok: false, error: "server" };
  }
  return { ok: true, path, uploadToken: signed.data.token };
}

/** The browser could not send the file (for example a full storage quota): note it so staff can see it. */
export async function reportProofUploadFailureAction(input: { number: string; token: string; message: string; size: number }): Promise<void> {
  const found = await payableOrder(String(input.number), String(input.token));
  if ("error" in found || !(await allowAttempt("proof-upload-failure", 10, 3600))) return;
  await noteUploadFailure(found.db, BUCKET, "website", String(input.message), Number.isSafeInteger(input.size) ? input.size : null);
}

export async function finishProofUploadAction(input: { number: string; token: string; path: string }): Promise<UploadResult> {
  const found = await payableOrder(String(input.number), String(input.token));
  if ("error" in found) return { ok: false, error: found.error! };
  const { db, orderId } = found;
  const path = String(input.path);
  if (!new RegExp(`^${orderId}/${UUID}\\.(jpg|png|webp)$`).test(path)) return { ok: false, error: "invalid" };
  // Already recorded (the same request twice): never touch a file that is evidence.
  const known = await db.from("payment_proofs").select("id").eq("storage_path", path).limit(1);
  if (known.error) return { ok: false, error: "server" };
  if (known.data.length) return { ok: true };

  const file = await db.storage.from(BUCKET).download(path);
  if (file.error) return { ok: false, error: "server" };
  const bytes = new Uint8Array(await file.data.arrayBuffer());
  const reject = async (error: UploadError): Promise<UploadResult> => {
    await db.storage.from(BUCKET).remove([path]);       // never leave an orphan file behind
    return { ok: false, error };
  };
  if (bytes.length === 0) return reject("invalid");
  if (bytes.length > MAX_PROOF_BYTES) return reject("too_large");
  const kind = detectImage(bytes);
  if (!kind || !path.endsWith(`.${kind.ext}`)) return reject("bad_type");

  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { error } = await db.rpc("record_payment_proof", { p_order: orderId, p_source: "WEBSITE", p_path: path, p_mime: kind.mime, p_size: bytes.length, p_sha256: sha, p_whatsapp_from: null });
  if (error) {
    if (/duplicate|unique/i.test(error.message)) return reject("duplicate");
    if (error.message.includes("PROOF_NOT_ACCEPTED")) return reject("not_accepted");
    return reject("server");
  }
  kickNotifications();
  return { ok: true };
}
