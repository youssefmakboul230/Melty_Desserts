import { NextResponse } from "next/server";
import { publicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Liveness + Supabase auth and database reachability (503 when degraded, for uptime monitors). Says nothing about secrets. */
export async function GET() {
  const env = publicEnv();
  let supabase = "unreachable";
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
    });
    supabase = res.ok ? "ok" : `http_${res.status}`;
  } catch {}

  // A real read of public data: the auth service can answer while the database is paused or down.
  let database = "unreachable";
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/delivery_zones?select=id&limit=1`, { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } });
    database = res.ok ? "ok" : `http_${res.status}`;
  } catch {}
  const healthy = supabase === "ok" && database === "ok";
  return NextResponse.json({ status: healthy ? "ok" : "degraded", supabase, database }, { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
