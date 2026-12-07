import "server-only";
import { thresholdsFrom, type StoredFile } from "@/lib/storage";
import { productImageUrl } from "@/lib/supabase/anon";
import type { Permission } from "@/lib/permissions";
import { staffDb } from "@/server/admin-data";
import { createAdminClient } from "@/server/supabase-admin";

export type Usage = { database_bytes: number; categories: { category: string; files: number; bytes: number }[]; tables: { name: string; bytes: number; approx_rows: number }[] };

export async function getStorageOverview() {
  const db = await staffDb();
  const [usage, thresholds, snapshots, failures] = await Promise.all([
    db.rpc("storage_usage"),
    db.from("business_settings").select("value").eq("key", "storage_thresholds").maybeSingle(),
    db.from("usage_snapshots").select("day, database_bytes, storage_bytes").order("day", { ascending: false }).limit(30),
    db.from("upload_failures").select("id, bucket, source, message, created_at").order("created_at", { ascending: false }).limit(10),
  ]);
  if (usage.error) throw new Error(usage.error.message);
  return {
    usage: usage.data as unknown as Usage, thresholds: thresholdsFrom(thresholds.data?.value),
    snapshots: [...(snapshots.data ?? [])].reverse(), failures: failures.data ?? [],
  };
}

/** A short-lived link to look at a file. Payment screenshots only for people allowed to see payments. */
async function previews(files: StoredFile[], permissions: Permission[]) {
  const admin = createAdminClient();
  return Promise.all(files.map(async (f) => {
    if (!f.mime?.startsWith("image/")) return { ...f, url: null };
    if (f.bucket === "product-images") return { ...f, url: productImageUrl(f.path) };
    if (f.bucket === "payment-proofs" && !permissions.includes("payments.view")) return { ...f, url: null };
    const { data } = await admin.storage.from(f.bucket).createSignedUrl(f.path, 300);
    return { ...f, url: data?.signedUrl ?? null };
  }));
}
export type FileWithUrl = StoredFile & { url: string | null };

export async function browseFiles(q: { category: string; search: string; from: string | null; to: string | null; sort: string; offset: number; limit: number }, permissions: Permission[]) {
  const { data, error } = await (await staffDb()).rpc("storage_browse", {
    p_category: q.category, p_search: q.search, p_from: q.from, p_to: q.to, p_sort: q.sort, p_offset: q.offset, p_limit: q.limit,
  });
  if (error) throw new Error(error.message);
  const r = data as unknown as { total: number; bytes: number; files: StoredFile[] };
  return { total: r.total, bytes: r.bytes, files: await previews(r.files, permissions) };
}

export async function getCleanupData() {
  const db = await staffDb();
  const [rules, candidates, runs, deletions] = await Promise.all([
    db.from("storage_retention_rules").select("category, enabled, retention_days").order("category"),
    db.rpc("retention_candidates", { p_preview: true }),
    db.from("cleanup_runs").select("id, kind, trigger_source, status, started_at, files_deleted, bytes_freed, rows_affected, error").order("started_at", { ascending: false }).limit(15),
    db.from("storage_deletion_logs").select("path, category, size_bytes, method, deleted_at").order("deleted_at", { ascending: false }).limit(30),
  ]);
  if (candidates.error) throw new Error(candidates.error.message);
  return {
    rules: rules.data ?? [], candidates: (candidates.data ?? []) as (StoredFile & { retention_days: number; enabled: boolean })[],
    runs: runs.data ?? [], deletions: (deletions.data ?? []) as { path: string; category: string; size_bytes: number; method: string; deleted_at: string }[],
  };
}

export type DatabaseCleanupCounts = { webhook_events: number; notifications: number; upload_failures: number; carts: number };
export async function previewDatabaseCleanup(): Promise<DatabaseCleanupCounts> {
  const { data, error } = await (await staffDb()).rpc("database_cleanup", { p_execute: false });
  if (error) throw new Error(error.message);
  return data as unknown as DatabaseCleanupCounts;
}
