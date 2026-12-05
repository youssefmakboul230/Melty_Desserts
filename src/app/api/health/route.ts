import { NextResponse } from "next/server";
import { publicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Liveness + Supabase reachability. Reveals no secrets or customer data. */
export async function GET() {
  const env = publicEnv();
  let supabase = "unreachable";
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
    });
    supabase = res.ok ? "ok" : `http_${res.status}`;
  } catch {}
  return NextResponse.json(
    { status: "ok", supabase },
    { headers: { "Cache-Control": "no-store" } },
  );
}
