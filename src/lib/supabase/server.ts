import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";
import { isSessionOnly, SESSION_ONLY_COOKIE, sessionCookieOptions } from "@/lib/supabase/session-cookies";

/** Per-request server client acting as the signed-in user (RLS applies). */
export async function createClient() {
  const env = publicEnv();
  const cookieStore = await cookies();
  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list) => {
          try {
            list.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, sessionCookieOptions(options, isSessionOnly(cookieStore.get(SESSION_ONLY_COOKIE)?.value))),
            );
          } catch {
            /* called from a Server Component; session refresh handled elsewhere */
          }
        },
      },
    },
  );
}
