"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { SESSION_ONLY_COOKIE } from "@/lib/supabase/session-cookies";
import { allowAttempt } from "@/server/rate-limit";

export type FormState = { error?: string; message?: string } | undefined;

const localeSchema = z.enum(["en", "ar"]);
const credentials = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });

/** Staff sign-in. Generic errors only: never reveal whether an email exists or whether it is a staff account. */
export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = localeSchema.catch("en").parse(formData.get("locale"));
  const parsed = credentials.safeParse({ email: String(formData.get("email") ?? "").trim().toLowerCase(), password: formData.get("password") });
  if (!parsed.success) return { error: "invalid" };
  if (!(await allowAttempt("sign-in", 20, 900))) return { error: "invalid" };

  // Must be set before signing in: the session cookies are written with the lifetime it asks for. Readable by browser code on purpose (see lib/supabase/client.ts).
  const jar = await cookies();
  if (formData.get("remember") === "on") jar.delete(SESSION_ONLY_COOKIE);
  else jar.set(SESSION_ONLY_COOKIE, "1", { path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" });

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "invalid" };

  const { data: perms } = await supabase.rpc("my_permissions");
  if (!Array.isArray(perms) || perms.length === 0) {
    await supabase.auth.signOut(); // authenticated but not staff (or deactivated): no admin session is kept
    return { error: "invalid" };
  }
  redirect(`/${locale}/admin`);
}

export async function signOutAction(formData: FormData) {
  const locale = localeSchema.catch("en").parse(formData.get("locale"));
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(`/${locale}/admin/login`);
}

/** Always answers the same way, whether or not the address exists (no account enumeration). */
export async function requestPasswordResetAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = z.email().max(254).safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (email.success && (await allowAttempt("password-reset", 5, 3600))) {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "https";
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? `${proto}://${host}`;
    const supabase = await createClient();
    await supabase.auth.resetPasswordForEmail(email.data, {
      redirectTo: `${site}/auth/callback?next=${encodeURIComponent("/en/admin/reset-password")}`,
    });
  }
  return { message: "sent" };
}

const newPassword = z.string().min(10).max(128)
  .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p), "weak");

export async function updatePasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = localeSchema.catch("en").parse(formData.get("locale"));
  const parsed = newPassword.safeParse(formData.get("password"));
  if (!parsed.success) return { error: "weak" };
  if (formData.get("password") !== formData.get("confirm")) return { error: "mismatch" };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "session" };           // only reachable with a valid recovery session
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) return { error: "failed" };
  await supabase.auth.signOut();
  redirect(`/${locale}/admin/login?reset=1`);
}
