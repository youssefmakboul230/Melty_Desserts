import { describe, expect, it } from "vitest";
import { isSessionOnly, sessionCookieOptions } from "../src/lib/supabase/session-cookies";

describe("remember me: lifetime of the session cookies", () => {
  const long = { path: "/", sameSite: "lax" as const, maxAge: 34_560_000 };
  it("remembered: keeps the long lifetime", () => expect(sessionCookieOptions(long, false)).toEqual(long));
  it("not remembered: no lifetime, everything else kept", () => {
    expect(sessionCookieOptions({ ...long, expires: new Date() }, true)).toEqual({ path: "/", sameSite: "lax" });
    expect(long.maxAge).toBe(34_560_000);
  });
  it("a marker being deleted (empty value) counts as remembered", () => {
    expect([undefined, "", "1"].map(isSessionOnly)).toEqual([false, false, true]);
  });
  it("signing out still deletes the cookies", () => expect(sessionCookieOptions({ ...long, maxAge: 0 }, true).maxAge).toBe(0));
});
