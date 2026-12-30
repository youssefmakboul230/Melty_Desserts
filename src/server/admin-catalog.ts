import "server-only";
import { productImageUrl } from "@/lib/supabase/anon";
import { staffDb } from "@/server/admin-data";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
const pick = (rows: Rec[] | null | undefined, locale: string) => (rows ?? []).find((r) => r.locale === locale) ?? (rows ?? [])[0] ?? null;

export type CategoryOpt = { id: string; name: string };
export async function listCategoryOptions(locale: string): Promise<CategoryOpt[]> {
  const { data } = await (await staffDb()).from("categories").select("id, display_order, category_translations(locale, name)").order("display_order");
  return ((data ?? []) as Rec[]).map((c) => ({ id: c.id, name: pick(c.category_translations, locale)?.name ?? c.id.slice(0, 8) }));
}

export type MenuOption = { id: string; kind: string; nameEn: string; nameAr: string; order: number };
export async function listMenuOptions(): Promise<MenuOption[]> {
  const { data, error } = await (await staffDb()).from("product_options").select("id, kind, name_en, name_ar, display_order").order("display_order").order("name_en");
  if (error) throw new Error(`Failed to load product options: ${error.message}`);
  return ((data ?? []) as Rec[]).map((o) => ({ id: o.id, kind: o.kind, nameEn: o.name_en, nameAr: o.name_ar, order: o.display_order }));
}

export type ProductRow = { id: string; name: string; slug: string; status: string; image: string | null; variants: number; min: number | null; max: number | null; stock: number | null; categories: string[]; featured: boolean;
  bestSeller: boolean; isNew: boolean; hidden: boolean; categoryIds: string[]; options: string[]; order: number; createdAt: string; lowStock: boolean; sizes: { id: string; label: string; active: boolean }[] };

export type CatalogFilters = {
  q?: string; status?: string; category?: string; chocolate?: string; filling?: string; nut?: string; shape?: string;
  /** "featured" | "best" | "new" | "nophoto" */ flag?: string;
  /** "low" | "out" */ stock?: string;
  /** "regular" (default) | "hidden" (the hidden Mix Box choices) | "all" */ scope?: string;
  /** "order" (default) | "new" | "name" | "price" | "stock" */ sort?: string;
};

export async function listCatalog(locale: string, f: CatalogFilters = {}): Promise<ProductRow[]> {
  const db = await staffDb();
  let qb = db.from("products").select(`id, slug, status, is_featured, is_best_seller, is_new, is_component, display_order, created_at, chocolate_id, filling_id, nut_id, shape_id,
    product_translations(locale, name), product_images(storage_path, is_primary, display_order),
    product_variants(id, sku, label_en, label_ar, price, sale_price, is_active, display_order, inventory(quantity, low_stock_threshold)), product_categories(category_id)`).order("created_at", { ascending: false }).limit(1000);
  if (["ACTIVE", "INACTIVE", "ARCHIVED"].includes(f.status ?? "")) qb = qb.eq("status", f.status!);
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  if (uuid(f.chocolate)) qb = qb.eq("chocolate_id", f.chocolate!);
  if (uuid(f.filling)) qb = qb.eq("filling_id", f.filling!);
  if (uuid(f.nut)) qb = qb.eq("nut_id", f.nut!);
  if (uuid(f.shape)) qb = qb.eq("shape_id", f.shape!);
  const scope = f.scope === "hidden" || f.scope === "all" ? f.scope : "regular";
  if (scope === "regular") qb = qb.eq("is_component", false); else if (scope === "hidden") qb = qb.eq("is_component", true);
  const [{ data }, cats] = await Promise.all([qb, listCategoryOptions(locale)]);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const needle = (f.q ?? "").trim().toLowerCase();
  const rows = ((data ?? []) as Rec[]).map((p) => {
    const names = (p.product_translations ?? []).map((t: Rec) => t.name).join(" ");
    const img = [...(p.product_images ?? [])].sort((a: Rec, b: Rec) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order)[0];
    const vs = (p.product_variants ?? []) as Rec[];
    const prices = vs.map((v) => Number(v.sale_price ?? v.price)).filter((n) => n > 0);
    const invOf = (v: Rec) => (Array.isArray(v.inventory) ? v.inventory[0] : v.inventory) as Rec | null | undefined;
    const hasStock = vs.some((v) => v.inventory);
    const stock = hasStock ? vs.reduce((n, v) => n + Number(invOf(v)?.quantity ?? 0), 0) : null;
    const lowStock = vs.some((v) => { const i = invOf(v); return !!i && Number(i.quantity) <= Number(i.low_stock_threshold); });
    const cids = (p.product_categories ?? []).map((c: Rec) => c.category_id as string);
    return { id: p.id, name: pick(p.product_translations, locale)?.name ?? p.slug, slug: p.slug, status: p.status, featured: p.is_featured, bestSeller: p.is_best_seller, isNew: p.is_new, hidden: p.is_component,
      image: img ? productImageUrl(img.storage_path) : null, variants: vs.length, min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null, stock, lowStock,
      categoryIds: cids, categories: cids.map((id: string) => catName.get(id)).filter(Boolean) as string[],
      options: [p.chocolate_id, p.filling_id, p.nut_id, p.shape_id].filter(Boolean) as string[], order: Number(p.display_order ?? 0), createdAt: String(p.created_at ?? ""),
      sizes: [...vs].sort((a, b) => a.display_order - b.display_order || a.price - b.price).map((v) => ({ id: v.id as string, label: ((locale === "ar" ? v.label_ar ?? v.label_en : v.label_en ?? v.label_ar) ?? v.sku) as string, active: v.is_active as boolean })), _hay: `${names} ${p.slug}` };
  }).filter((r) => {
    if (needle && !r._hay.toLowerCase().includes(needle)) return false;
    if (uuid(f.category) && !r.categoryIds.includes(f.category!)) return false;
    if (f.category === "none" && r.categoryIds.length) return false;
    if (f.flag === "featured" && !r.featured) return false;
    if (f.flag === "best" && !r.bestSeller) return false;
    if (f.flag === "new" && !r.isNew) return false;
    if (f.flag === "nophoto" && r.image) return false;
    if (f.stock === "out" && !(r.stock !== null && r.stock <= 0)) return false;
    if (f.stock === "low" && !r.lowStock) return false;
    return true;
  }).map((r) => { const { _hay, ...rest } = r; void _hay; return rest as ProductRow; });
  const by: Record<string, (a: ProductRow, b: ProductRow) => number> = {
    new: (a, b) => b.createdAt.localeCompare(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, locale),
    price: (a, b) => (a.min ?? Infinity) - (b.min ?? Infinity),
    stock: (a, b) => (a.stock ?? Infinity) - (b.stock ?? Infinity),
  };
  return rows.sort(by[f.sort ?? ""] ?? ((a, b) => a.order - b.order || a.name.localeCompare(b.name, locale)));
}

/** Kept for the pages that only need the plain list (offers). */
export const listProducts = (locale: string, q: string, status: string) => listCatalog(locale, { q, status });

export type VariantEdit = { id: string; sku: string; labelEn: string; labelAr: string; price: number; salePrice: number | null; weight: number | null; active: boolean; quantity: number | null; threshold: number | null; cost: number | null; order: number };
export type ProductEdit = {
  id: string; slug: string; status: string; featured: boolean; bestSeller: boolean; isNew: boolean; displayOrder: number;
  options: Record<"chocolate" | "filling" | "nut" | "shape", string>; pieces: number | null; mixShapeIds: string[];
  tr: Record<"en" | "ar", { name: string; description: string; ingredients: string; allergens: string; storage: string }>;
  categoryIds: string[]; variants: VariantEdit[]; images: { id: string; path: string; url: string; primary: boolean }[]; hasOrders: boolean; costVisible: boolean;
};
export async function getProductEdit(id: string, withCost: boolean): Promise<ProductEdit | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await staffDb();
  const { data: p } = await db.from("products").select(`id, slug, status, is_featured, is_best_seller, is_new, chocolate_id, filling_id, nut_id, shape_id, pieces, mix_shape_ids, display_order,
    product_translations(locale, name, description, ingredients, allergens, storage_instructions), product_categories(category_id),
    product_images(id, storage_path, is_primary, display_order),
    product_variants(id, sku, label_en, label_ar, price, sale_price, weight_grams, is_active, display_order, inventory(quantity, low_stock_threshold))`).eq("id", id).maybeSingle();
  if (!p) return null;
  const ids = ((p.product_variants ?? []) as Rec[]).map((v) => v.id);
  const [costs, used] = await Promise.all([
    ids.length && withCost ? db.from("variant_costs").select("variant_id, cost").in("variant_id", ids) : Promise.resolve({ data: [] as Rec[] }),
    db.from("order_items").select("id", { count: "exact", head: true }).eq("product_id", id),
  ]);
  const costMap = new Map(((costs.data ?? []) as Rec[]).map((c) => [c.variant_id, Number(c.cost)]));
  const trOf = (l: string) => { const r = ((p.product_translations ?? []) as Rec[]).find((t) => t.locale === l); return { name: r?.name ?? "", description: r?.description ?? "", ingredients: r?.ingredients ?? "", allergens: r?.allergens ?? "", storage: r?.storage_instructions ?? "" }; };
  return {
    id: p.id, slug: p.slug, status: p.status, featured: p.is_featured, bestSeller: p.is_best_seller, isNew: p.is_new, pieces: p.pieces, mixShapeIds: p.mix_shape_ids ?? [], options: { chocolate: p.chocolate_id ?? "", filling: p.filling_id ?? "", nut: p.nut_id ?? "", shape: p.shape_id ?? "" }, displayOrder: Number(p.display_order ?? 0), tr: { en: trOf("en"), ar: trOf("ar") },
    categoryIds: ((p.product_categories ?? []) as Rec[]).map((c) => c.category_id),
    variants: [...((p.product_variants ?? []) as Rec[])].sort((a, b) => a.display_order - b.display_order || a.price - b.price).map((v) => {
      const inv = Array.isArray(v.inventory) ? v.inventory[0] : v.inventory;
      return { id: v.id, sku: v.sku, labelEn: v.label_en ?? "", labelAr: v.label_ar ?? "", price: Number(v.price), salePrice: v.sale_price === null ? null : Number(v.sale_price), weight: v.weight_grams, active: v.is_active,
        quantity: inv ? Number(inv.quantity) : null, threshold: inv ? Number(inv.low_stock_threshold) : null, cost: costMap.has(v.id) ? costMap.get(v.id)! : null, order: Number(v.display_order ?? 0) };
    }),
    images: [...((p.product_images ?? []) as Rec[])].sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order).map((i) => ({ id: i.id, path: i.storage_path, url: productImageUrl(i.storage_path), primary: i.is_primary })),
    hasOrders: (used.count ?? 0) > 0, costVisible: withCost,
  };
}

export type StockRow = { variantId: string; product: string; label: string; sku: string; quantity: number; threshold: number; active: boolean };
export async function listStock(locale: string): Promise<StockRow[]> {
  const { data } = await (await staffDb()).from("product_variants").select(`id, sku, label_en, label_ar, is_active, display_order, inventory(quantity, low_stock_threshold),
    products(id, slug, status, product_translations(locale, name))`).order("sku").limit(1000);
  return ((data ?? []) as Rec[]).filter((v) => v.products?.status !== "ARCHIVED").map((v) => {
    const inv = Array.isArray(v.inventory) ? v.inventory[0] : v.inventory;
    return { variantId: v.id, product: pick(v.products?.product_translations, locale)?.name ?? v.products?.slug ?? v.sku, label: (locale === "ar" ? v.label_ar ?? v.label_en : v.label_en ?? v.label_ar) ?? "", sku: v.sku, quantity: Number(inv?.quantity ?? 0), threshold: Number(inv?.low_stock_threshold ?? 0), active: v.is_active };
  }).sort((a, b) => a.product.localeCompare(b.product) || a.label.localeCompare(b.label));
}
export async function recentMovements(locale: string) {
  const db = await staffDb();
  const { data } = await db.from("inventory_movements").select("id, movement_type, delta, previous_quantity, new_quantity, reason, created_at, created_by, order_id, product_variants(sku, label_en, label_ar, products(slug, product_translations(locale, name)))").order("created_at", { ascending: false }).limit(40);
  const rows = (data ?? []) as Rec[];
  const ids = [...new Set(rows.map((r) => r.created_by).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (ids.length) for (const p of (await db.from("profiles").select("id, full_name").in("id", ids)).data ?? []) names.set(p.id, p.full_name || p.id.slice(0, 8));
  return rows.map((r) => ({ id: r.id as string, type: r.movement_type as string, delta: r.delta as number, from: r.previous_quantity as number, to: r.new_quantity as number, reason: (r.reason ?? "") as string, at: r.created_at as string, by: r.created_by ? names.get(r.created_by) ?? "" : "",
    item: `${pick(r.product_variants?.products?.product_translations, locale)?.name ?? r.product_variants?.products?.slug ?? ""} ${(locale === "ar" ? r.product_variants?.label_ar ?? r.product_variants?.label_en : r.product_variants?.label_en ?? r.product_variants?.label_ar) ?? ""}`.trim() }));
}

export type CustomerRow = { id: string; name: string; phone: string; email: string | null; created: string; orders: number; spent: number; last: string | null };
export const CUSTOMER_PAGE = 30;
export async function listCustomers(q: string, page: number): Promise<{ rows: CustomerRow[]; total: number }> {
  const db = await staffDb();
  let qb = db.from("customers").select("id, full_name, phone, email, created_at", { count: "exact" }).order("created_at", { ascending: false });
  const needle = q.trim().replace(/[%,()]/g, "");
  if (needle) qb = qb.or(`full_name.ilike.%${needle}%,phone.ilike.%${needle}%,email.ilike.%${needle}%`);
  const from = (page - 1) * CUSTOMER_PAGE;
  const { data, count } = await qb.range(from, from + CUSTOMER_PAGE - 1);
  const cs = (data ?? []) as Rec[];
  const stats = new Map<string, { n: number; sum: number; last: string | null }>();
  if (cs.length) {
    const { data: os } = await db.from("orders").select("customer_id, total, status, created_at").in("customer_id", cs.map((c) => c.id)).neq("status", "CANCELLED").limit(5000);
    for (const o of (os ?? []) as Rec[]) { const s = stats.get(o.customer_id) ?? { n: 0, sum: 0, last: null }; s.n++; s.sum += Number(o.total); if (!s.last || o.created_at > s.last) s.last = o.created_at; stats.set(o.customer_id, s); }
  }
  return { total: count ?? 0, rows: cs.map((c) => ({ id: c.id, name: c.full_name, phone: c.phone, email: c.email, created: c.created_at, orders: stats.get(c.id)?.n ?? 0, spent: stats.get(c.id)?.sum ?? 0, last: stats.get(c.id)?.last ?? null })) };
}
export async function getCustomer(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await staffDb();
  const { data: c } = await db.from("customers").select("*").eq("id", id).maybeSingle();
  if (!c) return null;
  const [orders, addresses, notes] = await Promise.all([
    db.from("orders").select("id, order_number, status, payment_status, payment_method, total, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(200),
    db.from("customer_addresses").select("id, address_line, details, is_default").eq("customer_id", id).order("created_at", { ascending: false }),
    db.from("customer_notes").select("id, note, created_at, created_by").eq("customer_id", id).order("created_at", { ascending: false }),
  ]);
  const ids = [...new Set(((notes.data ?? []) as Rec[]).map((n) => n.created_by).filter(Boolean))] as string[];
  const people: Record<string, string> = {};
  if (ids.length) for (const p of (await db.from("profiles").select("id, full_name").in("id", ids)).data ?? []) people[p.id] = p.full_name || p.id.slice(0, 8);
  return { customer: c as Rec, orders: (orders.data ?? []) as Rec[], addresses: (addresses.data ?? []) as Rec[], notes: (notes.data ?? []) as Rec[], people };
}
