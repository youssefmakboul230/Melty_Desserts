"use server";
import { z } from "zod";
import { cairoLocalToIso } from "@/lib/admin/range";
import { errKey, field, finish, guard, num, randomCode, readLocale, textOf, uuidSchema } from "@/server/admin-guard";
import { staffDb } from "@/server/admin-data";

const CATS = ["ADS", "PACKAGING", "COURIER", "INGREDIENTS", "SALARIES", "RENT", "OTHER"] as const;

// ============================================================== expenses
export async function addExpenseAction(f: FormData) {
  const loc = readLocale(f);
  const amount = z.number().gt(0).max(100_000_000).safeParse(num(field(f, "amount")));
  const cat = z.enum(CATS).safeParse(field(f, "category")); const note = textOf(300).safeParse(field(f, "note"));
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(field(f, "spent_on"));
  if (!amount.success || !cat.success || !note.success || !day.success) finish("expenses", loc, "err", "invalid");
  await guard("finance.manage", loc, "expenses", async (u) => {
    const { error } = await (await staffDb()).from("expenses").insert({ spent_on: day.data, category: cat.data, amount: amount.data, note: note.data || null, created_by: u.id });
    const k = errKey(error); if (k) finish("expenses", loc, "err", k);
  });
  finish("expenses", loc, "ok", "saved");
}
export async function deleteExpenseAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish("expenses", loc, "err", "invalid");
  await guard("finance.manage", loc, "expenses", async () => {
    const r = await (await staffDb()).from("expenses").delete().eq("id", id.data).select("id");
    const k = errKey(r.error); if (k) finish("expenses", loc, "err", k);
    if (!r.data?.length) finish("expenses", loc, "err", "forbidden");
  });
  finish("expenses", loc, "ok", "deleted");
}

// ============================================================== offers
export async function createOfferAction(f: FormData) {
  const loc = readLocale(f);
  const en = textOf(120).min(1).safeParse(field(f, "name_en")); const ar = textOf(120).min(1).safeParse(field(f, "name_ar"));
  const scope = z.enum(["ALL", "CATEGORY", "PRODUCT"]).safeParse(field(f, "scope"));
  const pct = z.number().gt(0).max(90).safeParse(num(field(f, "percent")));
  const cat = uuidSchema.safeParse(field(f, "category")); const prod = uuidSchema.safeParse(field(f, "product"));
  const starts = field(f, "starts_at") ? cairoLocalToIso(field(f, "starts_at")) : null; const ends = field(f, "ends_at") ? cairoLocalToIso(field(f, "ends_at")) : null;
  if (!en.success || !ar.success || !scope.success || !pct.success || (field(f, "starts_at") && !starts) || (field(f, "ends_at") && !ends)
      || (scope.data === "CATEGORY" && !cat.success) || (scope.data === "PRODUCT" && !prod.success) || (starts && ends && ends <= starts)) finish("offers", loc, "err", "invalid");
  await guard("catalog.manage", loc, "offers", async (u) => {
    const { error } = await (await staffDb()).from("offers").insert({
      name_en: en.data, name_ar: ar.data, scope: scope.data, percent: pct.data, category_id: scope.data === "CATEGORY" ? cat.data : null,
      product_id: scope.data === "PRODUCT" ? prod.data : null, starts_at: starts, ends_at: ends, is_active: f.get("is_active") === "on", created_by: u.id });
    const k = errKey(error); if (k) finish("offers", loc, "err", k);
  });
  finish("offers", loc, "ok", "saved");
}
export async function toggleOfferAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id")); const on = field(f, "on") === "1";
  if (!id.success) finish("offers", loc, "err", "invalid");
  await guard("catalog.manage", loc, "offers", async () => {
    const r = await (await staffDb()).from("offers").update({ is_active: on }).eq("id", id.data).select("id");
    const k = errKey(r.error); if (k) finish("offers", loc, "err", k);
    if (!r.data?.length) finish("offers", loc, "err", "forbidden");
  });
  finish("offers", loc, "ok", "saved");
}
export async function deleteOfferAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish("offers", loc, "err", "invalid");
  await guard("catalog.manage", loc, "offers", async () => {
    const r = await (await staffDb()).from("offers").delete().eq("id", id.data).select("id");
    const k = errKey(r.error); if (k) finish("offers", loc, "err", k);
    if (!r.data?.length) finish("offers", loc, "err", "forbidden");
  });
  finish("offers", loc, "ok", "deleted");
}

// ============================================================== bundles
export async function createBundleAction(f: FormData) {
  const loc = readLocale(f);
  const en = textOf(200).min(1).safeParse(field(f, "name_en")); const ar = textOf(200).min(1).safeParse(field(f, "name_ar"));
  const price = z.number().min(0).max(1_000_000).safeParse(num(field(f, "price")));
  const parts = new Map<string, number>();
  for (let i = 1; i <= 8; i++) {
    const v = uuidSchema.safeParse(field(f, `variant_${i}`)); const q = num(field(f, `qty_${i}`));
    if (!v.success) continue;
    if (q === null || !Number.isInteger(q) || q < 1 || q > 99) finish("bundles", loc, "err", "invalid");
    parts.set(v.data, (parts.get(v.data) ?? 0) + q);
  }
  if (!en.success || !ar.success || !price.success || parts.size === 0) finish("bundles", loc, "err", "invalid");
  let newId = "";
  await guard("catalog.manage", loc, "bundles", async (_u, perms) => {
    const db = await staffDb();
    const { data: vs } = await db.from("product_variants").select("id, label_en, label_ar, products(product_translations(locale, name))").in("id", [...parts.keys()]);
    if (!vs || vs.length !== parts.size) finish("bundles", loc, "err", "invalid");
    type V = { id: string; label_en: string | null; label_ar: string | null; products: { product_translations: { locale: string; name: string }[] } | null };
    const nameOf = (v: V, l: "en" | "ar") => { const tr = v.products?.product_translations ?? []; const base = (tr.find((x) => x.locale === l) ?? tr[0])?.name ?? ""; const lab = l === "ar" ? v.label_ar ?? v.label_en : v.label_en ?? v.label_ar; return lab ? `${base} (${lab})` : base; };
    const list = (l: "en" | "ar") => (vs as unknown as V[]).map((v) => `${parts.get(v.id)} × ${nameOf(v, l)}`).join(l === "ar" ? "، " : ", ");
    const slug = `bundle-${randomCode(6).toLowerCase()}`;
    const made = await db.from("products").insert({ slug, status: "INACTIVE" }).select("id").single();
    const k = errKey(made.error); if (k || !made.data) finish("bundles", loc, "err", k ?? "failed");
    const id = made.data!.id as string;
    const undo = async () => { await db.from("bundle_items").delete().eq("bundle_product_id", id); await db.from("product_variants").delete().eq("product_id", id); await db.from("products").delete().eq("id", id); };
    const tr = await db.from("product_translations").insert([
      { product_id: id, locale: "en", name: en.data, description: `Includes: ${list("en")}.` },
      { product_id: id, locale: "ar", name: ar.data, description: `يحتوي على: ${list("ar")}.` }]);
    if (tr.error) { await undo(); finish("bundles", loc, "err", errKey(tr.error) ?? "failed"); }
    const variant = await db.from("product_variants").insert({ product_id: id, sku: `MD-${randomCode(6)}`, price: price.data }).select("id").single();
    if (variant.error || !variant.data) { await undo(); finish("bundles", loc, "err", errKey(variant.error) ?? "failed"); }
    const items = await db.from("bundle_items").insert([...parts].map(([variant_id, quantity]) => ({ bundle_product_id: id, variant_id, quantity })));
    if (items.error) { await undo(); finish("bundles", loc, "err", errKey(items.error) ?? "failed"); }
    const { data: shelf } = await db.from("categories").select("id").eq("slug", "bundles").maybeSingle();   // the Bundles section of the shop
    if (shelf) await db.from("product_categories").insert({ product_id: id, category_id: shelf.id });
    if (perms.includes("finance.manage")) {            // suggested cost = what is inside; editable on the product page
      const { data: cs } = await db.from("variant_costs").select("variant_id, cost").in("variant_id", [...parts.keys()]);
      if (cs && cs.length === parts.size) await db.from("variant_costs").insert({ variant_id: variant.data!.id, cost: cs.reduce((n, c) => n + Number(c.cost) * (parts.get(c.variant_id) ?? 0), 0) });
    }
    newId = id;
  });
  finish(`catalog/${newId}`, loc, "ok", "created");
}
