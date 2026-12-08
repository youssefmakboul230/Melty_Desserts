/** Pure rules for the Storage & Data Management pages. */
export const MB = 1024 * 1024;
/** Supabase Free plan limits (database 500 MB, file storage 1 GB). */
export const QUOTA = { database: 500 * MB, storage: 1024 * MB };
export const CATEGORIES = ["product_image", "payment_proof", "customer_upload", "brand_asset", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const FILE_SORTS = ["new", "old", "size"] as const;

export type StoredFile = {
  bucket: string; path: string; category: Category; size_bytes: number; mime: string | null; created_at: string;
  used_by: "product" | "archived_product" | "category" | "payment" | "chat" | null; order_id: string | null; order_number: string | null;
  keep_reason: "under_review" | "refund_review" | "awaiting_payment" | "awaiting_resubmission" | "open_conversation" | null;
  excluded: boolean; settled_at: string;
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < MB) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * MB) return `${(n / MB).toFixed(1)} MB`;
  return `${(n / (1024 * MB)).toFixed(2)} GB`;
}

export type Thresholds = { warn_percent: number; critical_percent: number };
export function thresholdsFrom(v: unknown): Thresholds {
  const o = (v ?? {}) as Partial<Thresholds>;
  const warn = Number(o.warn_percent); const critical = Number(o.critical_percent);
  return warn >= 1 && critical > warn && critical <= 100 ? { warn_percent: warn, critical_percent: critical } : { warn_percent: 70, critical_percent: 85 };
}
export const usageLevel = (used: number, quota: number, t: Thresholds): "ok" | "warn" | "critical" => {
  const pct = (used / quota) * 100;
  return pct >= t.critical_percent ? "critical" : pct >= t.warn_percent ? "warn" : "ok";
};

/** A file still shown somewhere on the site or in the admin needs an extra "yes, even though it is in use". */
export const isReferenced = (f: Pick<StoredFile, "used_by">) => f.used_by !== null && f.used_by !== "archived_product";

/**
 * What a manual deletion may do. Files in use need the extra confirmation. Unsettled payment evidence is blocked unless
 * `overrideProtected` is set, which the server allows only for the owner (super admin) who explicitly confirmed it.
 * Automatic cleanup never uses this: it does not see protected files at all.
 */
export function planDeletion(files: StoredFile[], confirmReferenced: boolean, overrideProtected = false) {
  const ok = (f: StoredFile) => (f.keep_reason !== null ? overrideProtected : confirmReferenced || !isReferenced(f));
  return {
    allowed: files.filter(ok),
    blocked: files.filter((f) => f.keep_reason !== null && !overrideProtected),
    needsConfirm: files.filter((f) => f.keep_reason === null && !ok(f)),
  };
}

export const fileKey = (f: { bucket: string; path: string }) => `${f.bucket}/${f.path}`;
export function parseFileKey(key: string): { bucket: string; path: string } | null {
  const i = key.indexOf("/");
  const bucket = key.slice(0, i); const path = key.slice(i + 1);
  return i > 0 && ["product-images", "payment-proofs", "customer-uploads", "brand-assets"].includes(bucket) && path && !path.includes("..") ? { bucket, path } : null;
}
