import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/database.types";

/**
 * Anonymous, cookie-less client for public storefront reads. It acts as the `anon` role, so Row Level Security
 * alone decides what is visible (active products only, public settings only, no inventory, no customers).
 */
export function createAnonClient() {
  const env = publicEnv();
  return createSupabaseClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Product photos go through our own domain (cloudflare/cache.mjs keeps them at the edge; next.config.ts forwards them in development). */
export const productImageUrl = (path: string) => `/img/${path.split("/").map(encodeURIComponent).join("/")}`;
/** The same photo straight from storage, for other systems that need a full address. */
export const productImageSourceUrl = (path: string) =>
  `${publicEnv().NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/product-images/${path.split("/").map(encodeURIComponent).join("/")}`;
export const brandAssetUrl = (path: string) =>
  `${publicEnv().NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/brand-assets/${path.split("/").map(encodeURIComponent).join("/")}`;
