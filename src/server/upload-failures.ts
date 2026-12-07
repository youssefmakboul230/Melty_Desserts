import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Remembers a failed upload so staff can see it (for example a full storage quota). Never throws. */
export async function noteUploadFailure(db: SupabaseClient, bucket: string, source: "website" | "admin" | "whatsapp", message: string, size: number | null) {
  try {
    await db.from("upload_failures").insert({ bucket, source, message: message.slice(0, 300), size_bytes: size });
  } catch { /* reporting must never break the upload flow */ }
}
