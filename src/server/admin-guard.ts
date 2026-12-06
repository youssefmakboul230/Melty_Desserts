import "server-only";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Permission } from "@/lib/permissions";
import { AuthzError, requirePermission } from "@/server/auth";

/** Shared helpers for admin server actions (kept out of the "use server" files, which may only export actions). */
export const localeSchema = z.enum(["en", "ar"]);
export const uuidSchema = z.uuid();
export const textOf = (max: number) => z.string().trim().max(max);
export const field = (f: FormData, k: string) => String(f.get(k) ?? "");
export const readLocale = (f: FormData) => localeSchema.catch("en").parse(f.get("locale"));

/** Redirects back to an admin page with ?ok=<key> or ?err=<key> (the page only looks up known keys). */
export function finish(path: string, loc: string, kind: "ok" | "err", key: string): never {
  redirect(`/${loc}/admin/${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(key)}`);
}

/** Authorizes on the server first; a missing permission becomes a "forbidden" message instead of an error page. */
export async function guard<T>(perm: Permission, loc: string, path: string, body: (user: { id: string }, permissions: Permission[]) => Promise<T>): Promise<T> {
  let r;
  try { r = await requirePermission(perm); } catch (e) {
    if (e instanceof AuthzError) finish(path, loc, "err", "forbidden");
    throw e;
  }
  return body(r.user, r.permissions);
}

/** Maps a Postgres/PostgREST error to one of the known message keys. */
export function errKey(e: { message?: string; code?: string } | null): string | null {
  if (!e) return null;
  const m = e.message ?? "";
  if (e.code === "42501" || /permission|not allowed|row-level/i.test(m)) return "forbidden";
  if (e.code === "23505") return "duplicate";
  if (e.code === "23503") return "inuse";
  if (e.code === "23514") return "invalid";
  if (/insufficient stock/i.test(m)) return "stock";
  if (/reason is required/i.test(m)) return "reason";
  return "failed";
}

export const num = (v: string): number | null => { const s = v.trim().replace(",", "."); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
export const randomCode = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
