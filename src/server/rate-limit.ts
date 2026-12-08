import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/server/supabase-admin";

/**
 * Per-visitor limit for actions open to everyone. The address is only stored as a keyed hash, and entries expire within a day.
 * If the limiter itself cannot be reached the action is allowed: a broken limiter must not stop real orders.
 */
export async function allowAttempt(action: string, max: number, windowSeconds: number): Promise<boolean> {
  try {
    const h = await headers();
    const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim();
    const secret = process.env.SUPABASE_SECRET_KEY;
    if (!ip || !secret) return true;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`melty-rate:${secret}:${ip}`));
    const key = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
    const { data, error } = await createAdminClient().rpc("take_rate_slot", { p_action: action, p_key: key, p_max: max, p_window_seconds: windowSeconds });
    return error ? true : data !== false;
  } catch {
    return true;
  }
}
