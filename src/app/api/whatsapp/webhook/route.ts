import { NextResponse, type NextRequest } from "next/server";
import { parseWebhook } from "@/lib/whatsapp/parse";
import { safeEqual, verifySignature } from "@/lib/whatsapp/signature";
import { createAdminClient } from "@/server/supabase-admin";
import { handleWebhook } from "@/server/whatsapp/inbound";
import { waEnv } from "@/server/whatsapp/shared";

export const dynamic = "force-dynamic";
const MAX_BODY = 1_000_000;

/** Meta calls this once when you press "Verify and save" in the app dashboard. */
export async function GET(req: NextRequest) {
  const { verifyToken } = waEnv();
  const p = req.nextUrl.searchParams;
  const token = p.get("hub.verify_token");
  if (verifyToken && p.get("hub.mode") === "subscribe" && token && safeEqual(token, verifyToken) && p.get("hub.challenge")) {
    return new NextResponse(p.get("hub.challenge"), { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new NextResponse("forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const env = waEnv();
  if (!env.appSecret || !env.config) return NextResponse.json({ error: "whatsapp is not configured" }, { status: 503 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  // Anyone can POST to a public URL. Only Meta knows the app secret, so only Meta's requests get past this line.
  if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256"), env.appSecret))) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  const result = await handleWebhook(createAdminClient(), parseWebhook(body, env.config.phoneNumberId), { cfg: env.config });
  return NextResponse.json({ ok: result.errors === 0, ...result }, { status: result.errors > 0 ? 500 : 200 });     // 500 makes Meta retry; finished events are never repeated
}
