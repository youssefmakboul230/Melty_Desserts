import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cairoToday } from "@/lib/admin/range";
import { fileKey, type StoredFile } from "@/lib/storage";

type Db = SupabaseClient;
type Method = "MANUAL" | "BULK" | "RETENTION";
export type RunResult = { deleted: number; bytes: number; failed: number };

/**
 * Deletes objects through the Storage API and records ONLY the ones the API says it removed.
 * `db` must be the service client; the caller authorizes the person first.
 */
export async function deleteFiles(db: Db, files: Pick<StoredFile, "bucket" | "path" | "category" | "size_bytes">[], method: Method, reason: string, actor: string | null): Promise<RunResult> {
  const trigger = actor ? "MANUAL" : "SCHEDULED";
  const run = await db.from("cleanup_runs").insert({ kind: "FILES", trigger_source: trigger, dry_run: false, status: "RUNNING", triggered_by: actor }).select("id").single();
  if (run.error) throw new Error(run.error.message);
  const removed: typeof files = [];
  let error: string | null = null;
  for (const bucket of new Set(files.map((f) => f.bucket))) {
    const mine = files.filter((f) => f.bucket === bucket);
    const res = await db.storage.from(bucket).remove(mine.map((f) => f.path));
    if (res.error) { error = res.error.message; continue; }
    const gone = new Set((res.data ?? []).map((o) => fileKey({ bucket, path: o.name })));
    removed.push(...mine.filter((f) => gone.has(fileKey(f))));
  }
  if (removed.length) {
    const rec = await db.rpc("record_file_deletions", {
      p_files: removed.map(({ bucket, path, category, size_bytes }) => ({ bucket, path, category, size_bytes })),
      p_method: method, p_reason: reason, p_run: run.data.id, p_actor: actor,
    });
    if (rec.error) error = rec.error.message;
  }
  const result = { deleted: removed.length, bytes: removed.reduce((s, f) => s + Number(f.size_bytes), 0), failed: files.length - removed.length };
  await db.from("cleanup_runs").update({
    status: error || result.failed ? "FAILED" : "SUCCEEDED", finished_at: new Date().toISOString(), files_deleted: result.deleted, bytes_freed: result.bytes,
    details: { method, requested: files.length }, error: error?.slice(0, 300) ?? (result.failed ? `${result.failed} file(s) were not removed` : null),
  }).eq("id", run.data.id);
  return result;
}

/** Applies the ENABLED retention rules. Unsettled evidence and excluded files are filtered out by the database. */
export async function runRetention(db: Db, actor: string | null): Promise<RunResult> {
  const { data, error } = await db.rpc("retention_candidates", { p_preview: false });
  if (error) throw new Error(error.message);
  const files = (data ?? []) as StoredFile[];
  return files.length ? deleteFiles(db, files, "RETENTION", "retention policy", actor) : { deleted: 0, bytes: 0, failed: 0 };
}

export async function takeSnapshot(db: Db): Promise<void> {
  const { data, error } = await db.rpc("storage_usage");
  if (error) throw new Error(error.message);
  const u = data as { database_bytes: number; categories: { files: number; bytes: number }[] };
  const res = await db.from("usage_snapshots").upsert({
    day: cairoToday(), database_bytes: u.database_bytes,
    storage_bytes: u.categories.reduce((s, c) => s + Number(c.bytes), 0), files: u.categories.reduce((s, c) => s + Number(c.files), 0),
  }, { onConflict: "day" });
  if (res.error) throw new Error(res.error.message);
}

/** The scheduled job. It may be called every few minutes but only does its work once per Cairo day. */
export async function dailyMaintenance(db: Db): Promise<{ ran: boolean } & Partial<RunResult>> {
  const seen = await db.from("usage_snapshots").select("day").eq("day", cairoToday()).maybeSingle();
  if (seen.error) throw new Error(seen.error.message);
  if (seen.data) return { ran: false };
  await takeSnapshot(db);                    // first, so a failing cleanup is not repeated every two minutes
  try { await (db.rpc as unknown as (f: string, a: Record<string, unknown>) => PromiseLike<unknown>)("site_analytics_purge", { p_days: 180 }); } catch { /* analytics tables may not exist yet */ }
  return { ran: true, ...(await runRetention(db, null)) };
}
