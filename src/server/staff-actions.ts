"use server";
import { z } from "zod";
import { staffDb } from "@/server/admin-data";
import { errKey, field, finish, guard, readLocale, textOf, uuidSchema } from "@/server/admin-guard";
import { createAdminClient } from "@/server/supabase-admin";

const PATH = "settings/staff";
const roleId = z.coerce.number().int().min(1).max(999);

/**
 * Adds a staff member. An existing account only receives the role (its password is never touched here);
 * a new account is created with a temporary password the owner hands over. The role insert runs with the signed-in
 * person's own rights, so the database decides whether they may grant it.
 */
export async function addStaffAction(f: FormData) {
  const loc = readLocale(f);
  const email = z.email().max(200).safeParse(field(f, "email").trim().toLowerCase());
  const role = roleId.safeParse(field(f, "role"));
  const name = textOf(120).safeParse(field(f, "name"));
  const password = field(f, "password");
  if (!email.success || !role.success || !name.success) finish(PATH, loc, "err", "invalid");
  await guard("staff.manage", loc, PATH, async () => {
    const admin = createAdminClient();
    const found = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (found.error) finish(PATH, loc, "err", "failed");
    let userId = found.data.users.find((u) => u.email?.toLowerCase() === email.data)?.id;
    let created = false;
    if (!userId) {
      if (password.length < 12 || password.length > 72) finish(PATH, loc, "err", "password");
      const made = await admin.auth.admin.createUser({ email: email.data, password, email_confirm: true, user_metadata: { full_name: name.data, locale: loc } });
      if (made.error || !made.data.user) finish(PATH, loc, "err", "failed");
      userId = made.data.user.id;
      created = true;
    }
    const { error } = await (await staffDb()).from("user_roles").insert({ user_id: userId, role_id: role.data });
    if (error) {
      if (created) await admin.auth.admin.deleteUser(userId);        // do not leave a half-made account behind
      finish(PATH, loc, "err", errKey(error) ?? "failed");
    }
  });
  finish(PATH, loc, "ok", "created");
}

export async function removeRoleAction(f: FormData) {
  const loc = readLocale(f);
  const user = uuidSchema.safeParse(field(f, "user"));
  const role = roleId.safeParse(field(f, "role"));
  if (!user.success || !role.success) finish(PATH, loc, "err", "invalid");
  await guard("staff.manage", loc, PATH, async (me) => {
    if (user.data === me.id) finish(PATH, loc, "err", "self");
    const { data, error } = await (await staffDb()).from("user_roles").delete().eq("user_id", user.data).eq("role_id", role.data).select("user_id");
    const k = errKey(error); if (k) finish(PATH, loc, "err", k);
    if (!data?.length) finish(PATH, loc, "err", "forbidden");
  });
  finish(PATH, loc, "ok", "deleted");
}

export async function setStaffActiveAction(f: FormData) {
  const loc = readLocale(f);
  const user = uuidSchema.safeParse(field(f, "user"));
  if (!user.success) finish(PATH, loc, "err", "invalid");
  const active = field(f, "active") === "true";
  await guard("staff.manage", loc, PATH, async (me) => {
    if (user.data === me.id) finish(PATH, loc, "err", "self");
    const { data, error } = await (await staffDb()).from("profiles").update({ is_active: active }).eq("id", user.data).select("id");
    const k = errKey(error); if (k) finish(PATH, loc, "err", k);
    if (!data?.length) finish(PATH, loc, "err", "forbidden");
  });
  finish(PATH, loc, "ok", "saved");
}
