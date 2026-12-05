import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isPermission, type Permission } from "@/lib/permissions";

export class AuthzError extends Error {
  constructor(public readonly status: 401 | 403, message: string) {
    super(message);
  }
}

/** Authenticated user, validated against Supabase Auth on every call (never trust an unverified cookie). */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user;
});

/** Permissions come from the database (my_permissions), never from client input or JWT claims we don't control. */
export const getPermissions = cache(async (): Promise<Permission[]> => {
  if (!(await getUser())) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_permissions");
  if (error || !Array.isArray(data)) return [];
  return (data as string[]).filter(isPermission);
});

/** Use at the top of every server action / route handler that needs a permission. Throws AuthzError otherwise. */
export async function requirePermission(permission: Permission) {
  const user = await getUser();
  if (!user) throw new AuthzError(401, "Authentication required");
  const perms = await getPermissions();
  if (!perms.includes(permission)) throw new AuthzError(403, "Forbidden");
  return { user, permissions: perms };
}

/** Page guard: sends signed-out or non-staff users to the login page. */
export async function requireStaffPage(locale: string, permission?: Permission) {
  const user = await getUser();
  if (!user) redirect(`/${locale}/admin/login`);
  const permissions = await getPermissions();
  if (permissions.length === 0) redirect(`/${locale}/admin/login?error=forbidden`);
  if (permission && !permissions.includes(permission)) redirect(`/${locale}/admin?error=forbidden`);
  return { user, permissions };
}

/** Only same-site relative paths are accepted as post-login destinations (prevents open redirects). */
export function safeRedirectPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || /[\r\n]/.test(next)) return fallback;
  try {
    const u = new URL(next, "http://localhost");
    if (u.origin !== "http://localhost") return fallback;
  } catch {
    return fallback;
  }
  return next;
}
