import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import { cookieString, isSessionOnly, parseCookies, SESSION_ONLY_COOKIE, sessionCookieOptions } from "@/lib/supabase/session-cookies";

/** Browser client: uses the publishable key only; all access is governed by RLS. */
export function createClient() {
  const env = publicEnv();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (typeof document === "undefined") return createBrowserClient(url, key);
  // This client renews the staff session too (photo uploads), so it must respect "remember me" as the server does.
  const read = () => parseCookies(document.cookie);
  return createBrowserClient(url, key, {
    cookies: {
      getAll: read,
      setAll: (list) => {
        const sessionOnly = isSessionOnly(read().find((c) => c.name === SESSION_ONLY_COOKIE)?.value);
        for (const { name, value, options } of list) document.cookie = cookieString(name, value, sessionCookieOptions(options, sessionOnly));
      },
    },
  });
}
