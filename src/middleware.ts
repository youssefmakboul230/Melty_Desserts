import { createServerClient } from "@supabase/ssr";
import createIntlMiddleware from "next-intl/middleware";
import type { NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { isSessionOnly, SESSION_ONLY_COOKIE, sessionCookieOptions } from "@/lib/supabase/session-cookies";

const intl = createIntlMiddleware(routing);

export default async function middleware(request: NextRequest) {
  const response = intl(request);

  // Keep the Supabase session fresh for staff/admin pages only (the rest of the storefront is anonymous).
  if (/^\/(en|ar)\/admin(\/|$)/.test(request.nextUrl.pathname)) {
    const sessionOnly = isSessionOnly(request.cookies.get(SESSION_ONLY_COOKIE)?.value);
    const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => list.forEach(({ name, value, options }) => response.cookies.set(name, value, sessionCookieOptions(options, sessionOnly))),
      },
    });
    await supabase.auth.getUser();
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: ["/((?!api|auth|_next|_vercel|.*\\..*).*)"],
};
