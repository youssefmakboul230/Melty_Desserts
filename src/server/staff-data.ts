import "server-only";
import { staffDb } from "@/server/admin-data";
import { requirePermission } from "@/server/auth";
import { createAdminClient } from "@/server/supabase-admin";

export type Role = { id: number; key: string; nameEn: string; nameAr: string; permissions: number };
export type StaffMember = { id: string; email: string; name: string; active: boolean; roles: Role[]; lastSignIn: string | null };

export async function getStaff(): Promise<{ roles: Role[]; staff: StaffMember[] }> {
  await requirePermission("staff.manage");                // emails come from the service client, so check here too
  const db = await staffDb();
  const [roles, perms, grants, profiles, users] = await Promise.all([
    db.from("roles").select("id, key, name_en, name_ar").order("id"),
    db.from("role_permissions").select("role_id"),
    db.from("user_roles").select("user_id, role_id"),
    db.from("profiles").select("id, full_name, is_active"),
    createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  const list: Role[] = ((roles.data ?? []) as { id: number; key: string; name_en: string; name_ar: string }[]).map((r) => ({
    id: r.id, key: r.key, nameEn: r.name_en, nameAr: r.name_ar, permissions: ((perms.data ?? []) as { role_id: number }[]).filter((p) => p.role_id === r.id).length,
  }));
  const byId = new Map(list.map((r) => [r.id, r]));
  const profile = new Map(((profiles.data ?? []) as { id: string; full_name: string | null; is_active: boolean }[]).map((p) => [p.id, p]));
  const account = new Map((users.data?.users ?? []).map((u) => [u.id, u]));
  const rolesOf = new Map<string, Role[]>();
  for (const g of (grants.data ?? []) as { user_id: string; role_id: number }[]) {
    const r = byId.get(g.role_id);
    if (r) rolesOf.set(g.user_id, [...(rolesOf.get(g.user_id) ?? []), r]);
  }
  const staff = [...rolesOf.entries()].map(([id, r]) => ({
    id, roles: r, email: account.get(id)?.email ?? "", name: profile.get(id)?.full_name ?? "", active: profile.get(id)?.is_active ?? false, lastSignIn: account.get(id)?.last_sign_in_at ?? null,
  })).sort((a, b) => a.email.localeCompare(b.email));
  return { roles: list, staff };
}
