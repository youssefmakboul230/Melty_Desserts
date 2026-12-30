"use server";
import { createAdminClient } from "@/server/supabase-admin";
import { noteUploadFailure } from "@/server/upload-failures";
import { refresh } from "next/cache";
import { z } from "zod";
import { normalizePhone } from "@/lib/checkout/phone";
import { errKey, field, finish, guard, num, randomCode, readLocale, slugify, textOf, uuidSchema } from "@/server/admin-guard";
import { staffDb } from "@/server/admin-data";
import { AuthzError, requirePermission } from "@/server/auth";
import { thumbPath } from "@/lib/store/thumb";

const money = z.number().min(0).max(1_000_000);
const checked = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "1";
const ids = (f: FormData, k: string) => f.getAll(k).map(String).filter((v) => uuidSchema.safeParse(v).success);
const STATUS = z.enum(["ACTIVE", "INACTIVE", "ARCHIVED"]);

// ============================================================== products
export async function createProductAction(f: FormData) {
  const loc = readLocale(f);
  const nameEn = textOf(200).min(1).safeParse(field(f, "name_en")); const nameAr = textOf(200).min(1).safeParse(field(f, "name_ar"));
  const price = money.safeParse(num(field(f, "price")) ?? 0); const cost = num(field(f, "cost"));
  if (!nameEn.success || !nameAr.success || !price.success || (cost !== null && !money.safeParse(cost).success)) finish("catalog/new", loc, "err", "invalid");
  const cats = ids(f, "category");
  let newId = "";
  await guard("catalog.manage", loc, "catalog/new", async (_u, perms) => {
    const db = await staffDb();
    let slug = slugify(nameEn.data) || `product-${randomCode(4).toLowerCase()}`;
    let made = await db.from("products").insert({ slug, status: "INACTIVE" }).select("id").single();
    if (made.error?.code === "23505") { slug = `${slug}-${randomCode(3).toLowerCase()}`; made = await db.from("products").insert({ slug, status: "INACTIVE" }).select("id").single(); }
    const k = errKey(made.error); if (k || !made.data) finish("catalog/new", loc, "err", k ?? "failed");
    const id = made.data!.id as string;
    const undo = async () => { await db.from("product_variants").delete().eq("product_id", id); await db.from("products").delete().eq("id", id); };
    const tr = await db.from("product_translations").insert([{ product_id: id, locale: "en", name: nameEn.data }, { product_id: id, locale: "ar", name: nameAr.data }]);
    if (tr.error) { await undo(); finish("catalog/new", loc, "err", errKey(tr.error) ?? "failed"); }
    const v = await db.from("product_variants").insert({ product_id: id, sku: `MD-${randomCode(6)}`, price: price.data, display_order: 0 }).select("id").single();
    if (v.error || !v.data) { await undo(); finish("catalog/new", loc, "err", errKey(v.error) ?? "failed"); }
    if (cats.length) await db.from("product_categories").insert(cats.map((c) => ({ product_id: id, category_id: c })));
    if (cost !== null && perms.includes("finance.manage")) await db.from("variant_costs").insert({ variant_id: v.data!.id, cost });
    newId = id;
  });
  finish(`catalog/${newId}`, loc, "ok", "created");
}

export async function saveProductAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${id.data}`;
  const status = STATUS.safeParse(field(f, "status"));
  const tr = (["en", "ar"] as const).map((l) => ({
    locale: l, name: textOf(200).min(1).safeParse(field(f, `${l}_name`)), description: textOf(4000).safeParse(field(f, `${l}_description`)),
    ingredients: textOf(2000).safeParse(field(f, `${l}_ingredients`)), allergens: textOf(1000).safeParse(field(f, `${l}_allergens`)), storage: textOf(1000).safeParse(field(f, `${l}_storage`)),
  }));
  if (!status.success || tr.some((t) => !t.name.success || !t.description.success || !t.ingredients.success || !t.allergens.success || !t.storage.success)) finish(path, loc, "err", "invalid");
  const cats = ids(f, "category");
  const option = (k: string) => uuidSchema.safeParse(field(f, k)).data ?? null;
  const pieces = num(field(f, "pieces")); const mixShapes = ids(f, "mix_shape");
  if (pieces !== null && !(Number.isInteger(pieces) && pieces >= 1 && pieces <= 100)) finish(path, loc, "err", "invalid");
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    if (status.data === "ACTIVE") {
      const { count } = await db.from("product_variants").select("id", { count: "exact", head: true }).eq("product_id", id.data).eq("is_active", true);
      if (!count) finish(path, loc, "err", "nosize");
    }
    const up = await db.from("products").update({ status: status.data, is_featured: checked(f, "featured"), is_best_seller: checked(f, "best"), is_new: checked(f, "is_new"), chocolate_id: option("chocolate"), filling_id: option("filling"), nut_id: option("nut"), shape_id: option("shape"), pieces, mix_shape_ids: mixShapes, display_order: Math.min(9999, Math.max(0, Math.round(Number(field(f, "order")) || 0))) }).eq("id", id.data).select("id");
    const k = errKey(up.error); if (k) finish(path, loc, "err", k);
    if (!up.data?.length) finish(path, loc, "err", "forbidden");
    const rows = tr.map((t) => ({ product_id: id.data, locale: t.locale, name: t.name.data!, description: t.description.data || null, ingredients: t.ingredients.data || null, allergens: t.allergens.data || null, storage_instructions: t.storage.data || null }));
    const t2 = await db.from("product_translations").upsert(rows, { onConflict: "product_id,locale" });
    const k2 = errKey(t2.error); if (k2) finish(path, loc, "err", k2);
    await db.from("product_categories").delete().eq("product_id", id.data);
    if (cats.length) { const c = await db.from("product_categories").insert(cats.map((c) => ({ product_id: id.data, category_id: c }))); const k3 = errKey(c.error); if (k3) finish(path, loc, "err", k3); }
  });
  finish(path, loc, "ok", "saved");
}

export type SwitchResult = { ok: true } | { ok: false; error: "forbidden" | "nosize" | "lastsize" | "failed" };
const switchInput = z.object({ id: uuidSchema, on: z.boolean() });

/** The stop / start button: a stopped product keeps everything (sizes, prices, photos, stock) and is only hidden from customers. */
export async function setProductOnSaleAction(input: { id: string; on: boolean }): Promise<SwitchResult> {
  const p = switchInput.safeParse(input);
  if (!p.success) return { ok: false, error: "failed" };
  try { await requirePermission("catalog.manage"); } catch (e) { if (e instanceof AuthzError) return { ok: false, error: "forbidden" }; throw e; }
  const db = await staffDb();
  if (p.data.on) {
    const { count } = await db.from("product_variants").select("id", { count: "exact", head: true }).eq("product_id", p.data.id).eq("is_active", true);
    if (!count) return { ok: false, error: "nosize" };
  }
  const r = await db.from("products").update({ status: p.data.on ? "ACTIVE" : "INACTIVE" }).eq("id", p.data.id).neq("status", "ARCHIVED").select("id");
  if (r.error || !r.data?.length) return { ok: false, error: errKey(r.error) === "forbidden" ? "forbidden" : "failed" };
  refresh();
  return { ok: true };
}

/** Same for one size. The last size still on sale can't be stopped alone: the product itself is stopped instead. */
export async function setSizeOnSaleAction(input: { id: string; on: boolean }): Promise<SwitchResult> {
  const p = switchInput.safeParse(input);
  if (!p.success) return { ok: false, error: "failed" };
  try { await requirePermission("catalog.manage"); } catch (e) { if (e instanceof AuthzError) return { ok: false, error: "forbidden" }; throw e; }
  const db = await staffDb();
  if (!p.data.on) {
    const { data: v } = await db.from("product_variants").select("product_id").eq("id", p.data.id).maybeSingle();
    if (!v) return { ok: false, error: "failed" };
    const { count } = await db.from("product_variants").select("id", { count: "exact", head: true }).eq("product_id", v.product_id).eq("is_active", true).neq("id", p.data.id);
    if (!count) return { ok: false, error: "lastsize" };
  }
  const r = await db.from("product_variants").update({ is_active: p.data.on }).eq("id", p.data.id).select("id");
  if (r.error || !r.data?.length) return { ok: false, error: errKey(r.error) === "forbidden" ? "forbidden" : "failed" };
  refresh();
  return { ok: true };
}

export async function deleteProductAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${id.data}`;
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    const used = await db.from("order_items").select("id", { count: "exact", head: true }).eq("product_id", id.data);
    if ((used.count ?? 0) > 0) finish(path, loc, "err", "hasorders");
    const { data: imgs } = await db.from("product_images").select("storage_path").eq("product_id", id.data);
    const v = await db.from("product_variants").delete().eq("product_id", id.data);
    const kv = errKey(v.error); if (kv) finish(path, loc, "err", kv === "inuse" ? "hasorders" : kv);
    const p = await db.from("products").delete().eq("id", id.data).select("id");
    const k = errKey(p.error); if (k) finish(path, loc, "err", k === "inuse" ? "hasorders" : k);
    if (!p.data?.length) finish(path, loc, "err", "forbidden");
    if (imgs?.length) await db.storage.from("product-images").remove(imgs.flatMap((i) => [i.storage_path, thumbPath(i.storage_path)]));
  });
  finish("catalog", loc, "ok", "deleted");
}

// ============================================================== sizes & prices
export async function saveVariantsAction(f: FormData) {
  const loc = readLocale(f); const pid = uuidSchema.safeParse(field(f, "id"));
  if (!pid.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${pid.data}`;
  const rows = new Map<string, Record<string, string>>();
  for (const [k, v] of f.entries()) { const m = /^v\.([0-9a-f-]{36})\.(\w+)$/.exec(k); if (m) rows.set(m[1], { ...rows.get(m[1]), [m[2]]: String(v) }); }
  await guard("catalog.manage", loc, path, async (_u, perms) => {
    const db = await staffDb();
    const canCost = perms.includes("finance.manage");
    for (const [vid, r] of rows) {
      const price = money.safeParse(num(r.price ?? "") ?? 0); const sale = num(r.sale ?? ""); const weight = num(r.weight ?? ""); const cost = num(r.cost ?? "");
      if (!price.success || (sale !== null && !money.safeParse(sale).success) || (cost !== null && !money.safeParse(cost).success) || (weight !== null && !(Number.isInteger(weight) && weight > 0))) finish(path, loc, "err", "invalid");
      if (sale !== null && sale >= price.data) finish(path, loc, "err", "sale");
      const up = await db.from("product_variants").update({ label_en: textOf(80).parse(r.label_en ?? "") || null, label_ar: textOf(80).parse(r.label_ar ?? "") || null, price: price.data, sale_price: sale, weight_grams: weight, is_active: r.active === "on", ...("order" in r ? { display_order: Math.min(999, Math.max(0, Math.round(Number(r.order) || 0))) } : {}) })
        .eq("id", vid).eq("product_id", pid.data).select("id");
      const k = errKey(up.error); if (k) finish(path, loc, "err", k);
      if (!up.data?.length) finish(path, loc, "err", "forbidden");
      if (canCost && "cost" in r) {
        const c = cost === null ? await db.from("variant_costs").delete().eq("variant_id", vid) : await db.from("variant_costs").upsert({ variant_id: vid, cost }, { onConflict: "variant_id" });
        const kc = errKey(c.error); if (kc) finish(path, loc, "err", kc);
      }
    }
  });
  finish(path, loc, "ok", "sizes");
}

export async function addVariantAction(f: FormData) {
  const loc = readLocale(f); const pid = uuidSchema.safeParse(field(f, "id"));
  if (!pid.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${pid.data}`;
  const price = money.safeParse(num(field(f, "price")) ?? 0); const cost = num(field(f, "cost")); const weight = num(field(f, "weight"));
  const en = textOf(80).safeParse(field(f, "label_en")); const ar = textOf(80).safeParse(field(f, "label_ar"));
  if (!price.success || !en.success || !ar.success || (cost !== null && !money.safeParse(cost).success) || (weight !== null && !(Number.isInteger(weight) && weight > 0))) finish(path, loc, "err", "invalid");
  await guard("catalog.manage", loc, path, async (_u, perms) => {
    const db = await staffDb();
    const { count } = await db.from("product_variants").select("id", { count: "exact", head: true }).eq("product_id", pid.data);
    const v = await db.from("product_variants").insert({ product_id: pid.data, sku: `MD-${randomCode(6)}`, label_en: en.data || null, label_ar: ar.data || null, price: price.data, weight_grams: weight, display_order: count ?? 0 }).select("id").single();
    const k = errKey(v.error); if (k || !v.data) finish(path, loc, "err", k ?? "failed");
    if (cost !== null && perms.includes("finance.manage")) await db.from("variant_costs").insert({ variant_id: v.data!.id, cost });
  });
  finish(path, loc, "ok", "sizeAdded");
}

export async function deleteVariantAction(f: FormData) {
  const loc = readLocale(f); const pid = uuidSchema.safeParse(field(f, "id")); const vid = uuidSchema.safeParse(field(f, "vid"));
  if (!pid.success || !vid.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${pid.data}`;
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    const { count } = await db.from("product_variants").select("id", { count: "exact", head: true }).eq("product_id", pid.data);
    if ((count ?? 0) <= 1) finish(path, loc, "err", "lastsize");
    const r = await db.from("product_variants").delete().eq("id", vid.data).eq("product_id", pid.data).select("id");
    const k = errKey(r.error); if (k) finish(path, loc, "err", k === "inuse" ? "sizeused" : k);
    if (!r.data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", "sizeDeleted");
}

// ============================================================== photos (the file itself is uploaded from the browser with the staff session)
export async function addImageAction(input: { productId: string; path: string }): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ productId: uuidSchema, path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpe?g|png|webp|avif)$/i) }).safeParse(input);
  if (!p.success || !p.data.path.startsWith(`${p.data.productId}/`)) return { ok: false, error: "invalid" };
  try {
    return await guard("catalog.manage", "en", "catalog", async () => {
      const db = await staffDb();
      const { count } = await db.from("product_images").select("id", { count: "exact", head: true }).eq("product_id", p.data.productId);
      const r = await db.from("product_images").insert({ product_id: p.data.productId, storage_path: p.data.path, display_order: count ?? 0, is_primary: (count ?? 0) === 0 });
      return r.error ? { ok: false, error: errKey(r.error) ?? "failed" } : { ok: true };
    });
  } catch { return { ok: false, error: "forbidden" }; }
}

export async function reportUploadFailureAction(input: { message: string; size: number }): Promise<void> {
  try {
    await guard("catalog.manage", "en", "catalog", async () => {
      await noteUploadFailure(createAdminClient(), "product-images", "admin", String(input.message), Number.isSafeInteger(input.size) ? input.size : null);
    });
  } catch { /* reporting only */ }
}

export async function removeImageAction(f: FormData) {
  const loc = readLocale(f); const pid = uuidSchema.safeParse(field(f, "id")); const iid = uuidSchema.safeParse(field(f, "image"));
  if (!pid.success || !iid.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${pid.data}`;
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    const { data: img } = await db.from("product_images").select("storage_path, is_primary").eq("id", iid.data).eq("product_id", pid.data).maybeSingle();
    if (!img) finish(path, loc, "err", "invalid");
    const del = await db.from("product_images").delete().eq("id", iid.data).select("id");
    const k = errKey(del.error); if (k) finish(path, loc, "err", k);
    await db.storage.from("product-images").remove([img!.storage_path, thumbPath(img!.storage_path)]);
    if (img!.is_primary) {
      const { data: next } = await db.from("product_images").select("id").eq("product_id", pid.data).order("display_order").limit(1);
      if (next?.[0]) await db.from("product_images").update({ is_primary: true }).eq("id", next[0].id);
    }
  });
  finish(path, loc, "ok", "photoDeleted");
}

export async function setPrimaryImageAction(f: FormData) {
  const loc = readLocale(f); const pid = uuidSchema.safeParse(field(f, "id")); const iid = uuidSchema.safeParse(field(f, "image"));
  if (!pid.success || !iid.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${pid.data}`;
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    await db.from("product_images").update({ is_primary: false }).eq("product_id", pid.data);
    const r = await db.from("product_images").update({ is_primary: true }).eq("id", iid.data).eq("product_id", pid.data).select("id");
    const k = errKey(r.error); if (k) finish(path, loc, "err", k);
  });
  finish(path, loc, "ok", "primary");
}

/** Moves a photo one place earlier. The first photo is the main one. */
export async function moveImageAction(f: FormData) {
  const loc = readLocale(f); const pid = uuidSchema.safeParse(field(f, "id")); const iid = uuidSchema.safeParse(field(f, "image"));
  if (!pid.success || !iid.success) finish("catalog", loc, "err", "invalid");
  const path = `catalog/${pid.data}`;
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    const { data } = await db.from("product_images").select("id, is_primary, display_order").eq("product_id", pid.data);
    const order = [...(data ?? [])].sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order).map((i) => i.id as string);
    const at = order.indexOf(iid.data);
    if (at < 1) finish(path, loc, "err", "invalid");
    [order[at - 1], order[at]] = [order[at], order[at - 1]];
    for (const [n, id] of order.entries()) {
      const r = await db.from("product_images").update({ display_order: n, is_primary: n === 0 }).eq("id", id).eq("product_id", pid.data);
      const k = errKey(r.error); if (k) finish(path, loc, "err", k);
    }
  });
  finish(path, loc, "ok", "saved");
}

/** Adds or renames a chocolate type, filling, nut or shape. */
export async function saveOptionAction(f: FormData) {
  const loc = readLocale(f); const path = "catalog/options";
  const id = uuidSchema.safeParse(field(f, "id"));
  const kind = z.enum(["CHOCOLATE", "FILLING", "NUT", "SHAPE"]).safeParse(field(f, "kind"));
  const en = textOf(80).pipe(z.string().min(1)).safeParse(field(f, "name_en")); const ar = textOf(80).pipe(z.string().min(1)).safeParse(field(f, "name_ar"));
  const order = Math.min(999, Math.max(0, Math.round(Number(field(f, "order")) || 0)));
  if (!kind.success || !en.success || !ar.success) finish(path, loc, "err", "invalid");
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    const row = { kind: kind.data, name_en: en.data, name_ar: ar.data, display_order: order };
    const r = id.success ? await db.from("product_options").update(row).eq("id", id.data).select("id") : await db.from("product_options").insert(row).select("id");
    const k = errKey(r.error); if (k) finish(path, loc, "err", k);
    if (!r.data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", "saved");
}

export async function deleteOptionAction(f: FormData) {
  const loc = readLocale(f); const path = "catalog/options"; const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish(path, loc, "err", "invalid");
  await guard("catalog.manage", loc, path, async () => {
    const r = await (await staffDb()).from("product_options").delete().eq("id", id.data).select("id");
    const k = errKey(r.error); if (k) finish(path, loc, "err", k);
    if (!r.data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", "saved");
}

// ============================================================== inventory
export async function adjustStockAction(f: FormData) {
  const loc = readLocale(f); const vid = uuidSchema.safeParse(field(f, "variant"));
  const kind = z.enum(["RECEIVE", "DAMAGE", "MANUAL_CORRECTION"]).safeParse(field(f, "kind"));
  const qty = z.number().int().min(-100000).max(100000).safeParse(num(field(f, "qty")));
  const reason = textOf(300).safeParse(field(f, "reason"));
  const back = z.string().regex(/^(inventory|catalog\/[0-9a-f-]{36})$/).catch("inventory").parse(field(f, "back"));
  if (!vid.success || !kind.success || !qty.success || !reason.success || qty.data === 0) finish(back, loc, "err", "invalid");
  if (kind.data !== "RECEIVE" && !reason.data) finish(back, loc, "err", "reason");
  const delta = kind.data === "RECEIVE" ? Math.abs(qty.data) : kind.data === "DAMAGE" ? -Math.abs(qty.data) : qty.data;
  await guard("inventory.manage", loc, back, async () => {
    const { error } = await (await staffDb()).rpc("adjust_stock", { p_variant: vid.data, p_delta: delta, p_type: kind.data, p_reason: reason.data || null });
    const k = errKey(error); if (k) finish(back, loc, "err", k);
  });
  finish(back, loc, "ok", "stock");
}

export async function setStockAction(f: FormData) {
  const loc = readLocale(f); const vid = uuidSchema.safeParse(field(f, "variant"));
  const back = z.string().regex(/^(inventory|catalog\/[0-9a-f-]{36})$/).catch("inventory").parse(field(f, "back"));
  const qty = z.number().int().min(0).max(100000).safeParse(field(f, "out") === "1" ? 0 : num(field(f, "quantity")));
  if (!vid.success || !qty.success) finish(back, loc, "err", "invalid");
  await guard("inventory.manage", loc, back, async () => {
    const { error } = await (await staffDb()).rpc("set_stock", { p_variant: vid.data, p_quantity: qty.data });
    const k = errKey(error); if (k) finish(back, loc, "err", k);
  });
  finish(back, loc, "ok", "stock");
}

export async function setThresholdAction(f: FormData) {
  const loc = readLocale(f); const vid = uuidSchema.safeParse(field(f, "variant")); const t = z.number().int().min(0).max(100000).safeParse(num(field(f, "threshold")));
  if (!vid.success || !t.success) finish("inventory", loc, "err", "invalid");
  await guard("inventory.manage", loc, "inventory", async () => {
    const { error } = await (await staffDb()).rpc("set_low_stock_threshold", { p_variant: vid.data, p_threshold: t.data });
    const k = errKey(error); if (k) finish("inventory", loc, "err", k);
  });
  finish("inventory", loc, "ok", "threshold");
}

// ============================================================== customers
export async function saveCustomerAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish("customers", loc, "err", "invalid");
  const path = `customers/${id.data}`;
  const name = textOf(160).min(1).safeParse(field(f, "name")); const phone = textOf(20).min(6).safeParse(field(f, "phone"));
  const wa = textOf(20).safeParse(field(f, "whatsapp")); const email = textOf(200).safeParse(field(f, "email"));
  if (!name.success || !phone.success || !wa.success || !email.success || (wa.data && wa.data.length < 6) || (email.data && !z.email().safeParse(email.data).success)) finish(path, loc, "err", "invalid");
  await guard("customers.manage", loc, path, async () => {
    const r = await (await staffDb()).from("customers").update({ full_name: name.data, phone: normalizePhone(phone.data) ?? phone.data, whatsapp_number: (wa.data && normalizePhone(wa.data)) || wa.data || null, email: email.data || null }).eq("id", id.data).select("id");
    const k = errKey(r.error); if (k) finish(path, loc, "err", k);
    if (!r.data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", "saved");
}

export async function addCustomerNoteAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id")); const note = textOf(1000).min(1).safeParse(field(f, "note"));
  if (!id.success) finish("customers", loc, "err", "invalid");
  const path = `customers/${id.data}`;
  if (!note.success) finish(path, loc, "err", "invalid");
  await guard("customers.manage", loc, path, async (u) => {
    const { error } = await (await staffDb()).from("customer_notes").insert({ customer_id: id.data, note: note.data, created_by: u.id });
    const k = errKey(error); if (k) finish(path, loc, "err", k);
  });
  finish(path, loc, "ok", "note");
}
