import { NextResponse } from "next/server";
import { publicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Liveness + Supabase reachability + whether the server-only key works. Reveals no secrets or customer data (only ok / missing / an HTTP status). */
export async function GET() {
  const env = publicEnv();
  let supabase = "unreachable";
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
    });
    supabase = res.ok ? "ok" : `http_${res.status}`;
  } catch {}

  const key = process.env.SUPABASE_SECRET_KEY;
  let serverKey = "missing";
  if (key) {
    serverKey = "unreachable";
    try {
      const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/delivery_zones?select=id&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
      serverKey = res.ok ? "ok" : `rejected_http_${res.status}`;
    } catch {}
  }
  return NextResponse.json({ status: "ok", supabase, serverKey }, { headers: { "Cache-Control": "no-store" } });
}
