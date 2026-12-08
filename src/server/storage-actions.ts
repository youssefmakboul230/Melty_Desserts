"use server";
import { fileKey, parseFileKey, planDeletion, type StoredFile } from "@/lib/storage";
import { staffDb } from "@/server/admin-data";
import { errKey, field, finish, guard, num, readLocale } from "@/server/admin-guard";
import { deleteFiles, runRetention, takeSnapshot, type RunResult } from "@/server/storage-maintenance";
import { createAdminClient } from "@/server/supabase-admin";

const MAX_AT_ONCE = 100;
const CLEANUP = "storage/cleanup";

/** Single or bulk delete. The server looks every file up again; nothing the browser says about a file is trusted. */
export async function deleteFilesAction(f: FormData) {
  const loc = readLocale(f);
  const keys = [...new Set(f.getAll("file").map(String))];
  const parsed = keys.map(parseFileKey);
  if (!keys.length) finish("storage", loc, "err", "nofiles");
  if (keys.length > MAX_AT_ONCE || parsed.some((p) => !p)) finish("storage", loc, "err", "invalid");
  const confirmed = f.get("confirm_used") === "1";
  const reason = field(f, "reason").trim().slice(0, 300) || "removed by staff";
  const out = await guard("storage.delete", loc, "storage", async (user, permissions) => {
    const db = createAdminClient();
    const found: StoredFile[] = [];
    for (const bucket of new Set(parsed.map((p) => p!.bucket))) {
      const { data, error } = await db.rpc("storage_files_all").eq("bucket", bucket).in("path", parsed.filter((p) => p!.bucket === bucket).map((p) => p!.path));
      if (error) finish("storage", loc, "err", "failed");
      found.push(...((data ?? []) as StoredFile[]));
    }
    const wanted = new Set(keys);
    const files = found.filter((x) => wanted.has(fileKey(x)));
    // payment screenshots are payment evidence: removing them also needs permission to see payments
    if (files.some((x) => x.category === "payment_proof") && !permissions.includes("payments.view")) finish("storage", loc, "err", "forbidden");
    // only the owner may remove evidence that is still open, and only after ticking that box
    const override = f.get("confirm_protected") === "1" && (await (await staffDb()).rpc("is_super_admin")).data === true;
    const plan = planDeletion(files, confirmed, override);
    if (plan.needsConfirm.length) finish("storage", loc, "err", "referenced");
    if (!plan.allowed.length) finish("storage", loc, "err", plan.blocked.length ? "protected" : "invalid");
    const why = plan.allowed.some((x) => x.keep_reason) ? `owner override of protected evidence: ${reason}`.slice(0, 300) : reason;
    const result: RunResult = await deleteFiles(db, plan.allowed, keys.length > 1 ? "BULK" : "MANUAL", why, user.id);
    return { ...result, blocked: plan.blocked.length };
  });
  if (out.failed) finish("storage", loc, "err", "somefailed");
  finish("storage", loc, "ok", out.blocked ? "deletedSome" : "filesDeleted");
}

export async function excludeFileAction(f: FormData) {
  const loc = readLocale(f);
  const key = parseFileKey(field(f, "file"));
  const back = field(f, "back") === "files" ? "storage" : CLEANUP;
  if (!key) finish(back, loc, "err", "invalid");
  await guard("storage.configure", loc, back, async () => {
    const { error } = await (await staffDb()).rpc("set_file_exclusion", { p_bucket: key.bucket, p_path: key.path, p_excluded: f.get("excluded") === "1" });
    const k = errKey(error); if (k) finish(back, loc, "err", k);
  });
  finish(back, loc, "ok", "saved");
}

export async function saveRetentionRuleAction(f: FormData) {
  const loc = readLocale(f);
  const category = field(f, "category");
  const days = num(field(f, "days"));
  if (!["payment_proof", "customer_upload", "other"].includes(category) || days === null || !Number.isInteger(days) || days < 7 || days > 3650) finish(CLEANUP, loc, "err", "invalid");
  await guard("storage.configure", loc, CLEANUP, async (u) => {
    const { data, error } = await (await staffDb()).from("storage_retention_rules")
      .update({ enabled: f.get("enabled") === "1", retention_days: days, updated_by: u.id }).eq("category", category).select("category");
    const k = errKey(error); if (k) finish(CLEANUP, loc, "err", k);
    if (!data?.length) finish(CLEANUP, loc, "err", "forbidden");
  });
  finish(CLEANUP, loc, "ok", "saved");
}

export async function saveThresholdsAction(f: FormData) {
  const loc = readLocale(f);
  const warn = num(field(f, "warn"));
  const critical = num(field(f, "critical"));
  if (!warn || !critical || warn < 1 || critical <= warn || critical > 100) finish("storage", loc, "err", "invalid");
  await guard("storage.configure", loc, "storage", async (u) => {
    // business_settings is otherwise guarded by settings.manage; storage.configure is checked above, so the service role writes this one key
    const { error } = await createAdminClient().from("business_settings").update({ value: { warn_percent: warn, critical_percent: critical }, updated_by: u.id }).eq("key", "storage_thresholds");
    const k = errKey(error); if (k) finish("storage", loc, "err", k);
  });
  finish("storage", loc, "ok", "saved");
}

export async function runRetentionAction(f: FormData) {
  const loc = readLocale(f);
  const result = await guard("storage.cleanup", loc, CLEANUP, async (u) => {
    const db = createAdminClient();
    const r = await runRetention(db, u.id);
    await takeSnapshot(db);
    return r;
  });
  finish(CLEANUP, loc, result.failed ? "err" : "ok", result.failed ? "somefailed" : result.deleted ? "filesDeleted" : "nothing");
}

export async function runDatabaseCleanupAction(f: FormData) {
  const loc = readLocale(f);
  if (f.get("understood") !== "1") finish(CLEANUP, loc, "err", "invalid");
  await guard("database.cleanup", loc, CLEANUP, async () => {
    const { error } = await (await staffDb()).rpc("database_cleanup", { p_execute: true });
    const k = errKey(error); if (k) finish(CLEANUP, loc, "err", k);
  });
  finish(CLEANUP, loc, "ok", "cleaned");
}
