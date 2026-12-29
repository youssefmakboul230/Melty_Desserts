import { parseCookieHeader, serializeCookieHeader, type CookieOptions } from "@supabase/ssr";

/**
 * "Remember me" on the staff sign-in page.
 * Remembered (default): the session cookies are kept for a long time, so the browser stays signed in after it is closed.
 * Not remembered: the same cookies carry no lifetime, so they go when the browser is closed. A marker cookie (also without a lifetime)
 * says so, because Supabase writes the session cookies again on every token refresh and would make them long-lived.
 */
export const SESSION_ONLY_COOKIE = "melty-session-only";

/** Checks the value, not presence: within the request that deletes it, Next.js still reports the cookie, with an empty value. */
export const isSessionOnly = (marker: string | undefined) => marker === "1";

type Lifetime = { maxAge?: number; expires?: Date | number };

/** Options to write a session cookie with. Deleting a cookie (maxAge 0) is never changed. */
export function sessionCookieOptions<T extends Lifetime>(options: T, sessionOnly: boolean): T {
  if (!sessionOnly || options.maxAge === 0) return options;
  const kept = { ...options };
  delete kept.maxAge;
  delete kept.expires;
  return kept;
}

/** For browser code, which only has `document.cookie`. */
export const parseCookies = (header: string) => parseCookieHeader(header).map(({ name, value }) => ({ name, value: value ?? "" }));
export const cookieString = (name: string, value: string, options: CookieOptions) => serializeCookieHeader(name, value, options);
