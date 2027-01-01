import "server-only";
import { cache } from "react";
import { createAnonClient, productImageUrl } from "@/lib/supabase/anon";
import { isOnSale, unitPrice, discountPercent } from "@/lib/store/pricing";
import { getActiveOffers, offerPercentFor } from "@/server/offers";

export type StockInfo = { inStock: boolean; lowStock: boolean; maxQty: number };
export type VariantView = {
  id: string; sku: string; label: string | null; price: number; salePrice: number | null;
  unit: number; onSale: boolean; discountPercent: number; weightGrams: number | null; priced: boolean; stock?: StockInfo;
};
export type ProductView = {
  id: string; slug: string; name: string; description: string | null; ingredients: string | null;
  allergens: string | null; storageInstructions: string | null; isFeatured: boolean; isBestSeller: boolean;
  displayOrder: number; createdAt: string; images: { id: string; url: string; alt: string }[];
  variants: VariantView[]; categoryIds: string[]; fromPrice: number; fromListPrice: number;
  onSale: boolean; maxDiscount: number; searchText: string; soldOut?: boolean; isNew: boolean; priced: boolean;
  facts: { kind: OptionKind; value: string }[];
  shapeId: string | null; pieces: number | null; mixShapeIds: string[]; packGrams: number | null;
  /** A filling choice inside a box: never shown in the shop. */
  isComponent: boolean;
};
export type OptionKind = "CHOCOLATE" | "FILLING" | "NUT" | "SHAPE";
export type CategoryView = { id: string; slug: string; name: string; description: string | null; displayOrder: number };

const PRODUCT_SELECT = `
  id, slug, is_featured, is_best_seller, is_new, display_order, created_at, chocolate_id, filling_id, nut_id, shape_id, pieces, mix_shape_ids, is_component,
  product_translations (locale, name, description, ingredients, allergens, storage_instructions),
  product_variants (id, sku, label_en, label_ar, price, sale_price, weight_grams, is_active, display_order),
  product_images (id, storage_path, alt_en, alt_ar, display_order, is_primary),
  product_categories (category_id)`;

const pick = <T extends { locale: string }>(rows: T[], locale: string): T | undefined =>
  rows.find((r) => r.locale === locale) ?? rows.find((r) => r.locale === "en") ?? rows[0];

/** Hard cap so one request can never pull an unbounded catalog. Larger catalogs need server-side pagination (tracked for M9). */
export const CATALOG_LIMIT = 500;

const getOptions = cache(async () => {
  const { data, error } = await createAnonClient().from("product_options").select("id, kind, name_en, name_ar");
  if (error) throw new Error(`Failed to load product options: ${error.message}`);
  return new Map((data ?? []).map((o) => [o.id, o]));
});

/** `includeComponents` is only for filling a box: the filling choices are products that must never be listed or sold on their own. */
export const getActiveProducts = cache(async (locale: string, includeComponents = false): Promise<ProductView[]> => {
  const active = createAnonClient().from("products").select(PRODUCT_SELECT).eq("status", "ACTIVE");
  const { data, error } = await (includeComponents ? active : active.eq("is_component", false)).order("display_order").limit(CATALOG_LIMIT);
  if (error) throw new Error(`Failed to load products: ${error.message}`);

  const [offers, options] = await Promise.all([getActiveOffers(), getOptions()]);
  return (data ?? []).map((p) => {
    const tr = pick(p.product_translations, locale);
    const offerPercent = offerPercentFor(offers, p.id, p.product_categories.map((c) => c.category_id));
    const variants: VariantView[] = [...p.product_variants]
      .filter((v) => v.is_active)
      .sort((a, b) => a.display_order - b.display_order || a.price - b.price)
      .map((v) => {
        const priced = { price: Number(v.price), salePrice: v.sale_price == null ? null : Number(v.sale_price), offerPercent };
        return {
          id: v.id, sku: v.sku, label: (locale === "ar" ? v.label_ar ?? v.label_en : v.label_en ?? v.label_ar) ?? null,
          ...priced, unit: unitPrice(priced), onSale: isOnSale(priced), discountPercent: discountPercent(priced), weightGrams: v.weight_grams, priced: priced.price > 0,
        };
      });
    const images = [...p.product_images]
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order)
      .map((i) => ({ id: i.id, url: productImageUrl(i.storage_path), alt: (locale === "ar" ? i.alt_ar ?? i.alt_en : i.alt_en ?? i.alt_ar) ?? tr?.name ?? "" }));
    const allNames = p.product_translations.map((t) => t.name).join(" ");
    const sellable = variants.filter((v) => v.priced);
    const facts = [p.chocolate_id, p.filling_id, p.nut_id, p.shape_id].flatMap((id) => {
      const o = id ? options.get(id) : undefined;
      return o ? [{ kind: o.kind as OptionKind, value: locale === "ar" ? o.name_ar : o.name_en }] : [];
    });
    return {
      priced: sellable.length > 0, facts,
      isComponent: p.is_component, shapeId: p.shape_id, pieces: p.pieces, mixShapeIds: p.mix_shape_ids ?? [], packGrams: variants.length === 1 ? variants[0].weightGrams : null,
      id: p.id, slug: p.slug, name: tr?.name ?? p.slug, description: tr?.description ?? null, ingredients: tr?.ingredients ?? null,
      allergens: tr?.allergens ?? null, storageInstructions: tr?.storage_instructions ?? null,
      isFeatured: p.is_featured, isBestSeller: p.is_best_seller, displayOrder: p.display_order, createdAt: p.created_at,
      images, variants, categoryIds: p.product_categories.map((c) => c.category_id),
      fromPrice: sellable.length ? Math.min(...sellable.map((v) => v.unit)) : 0,
      fromListPrice: sellable.length ? Math.min(...sellable.map((v) => v.price)) : 0,
      onSale: variants.some((v) => v.onSale), maxDiscount: Math.max(0, ...variants.map((v) => v.discountPercent)),
      searchText: `${allNames} ${tr?.description ?? ""}`,
      isNew: p.is_new,
    };
  }).filter((p) => p.variants.length > 0 && (includeComponents || !p.isComponent));   // a product with no purchasable variant is not shown
});

export const getCategories = cache(async (locale: string): Promise<CategoryView[]> => {
  // A category whose products are all stopped would be an empty page, so it is hidden until one of them is back on sale.
  // (The product list is shared with the rest of the page, so this costs no extra query.)
  const [{ data, error }, products] = await Promise.all([createAnonClient()
    .from("categories").select("id, slug, display_order, category_translations (locale, name, description)")
    .eq("is_active", true).order("display_order"), getActiveProducts(locale)]);
  const used = new Set(products.flatMap((p) => p.categoryIds));
  if (error) throw new Error(`Failed to load categories: ${error.message}`);
  return (data ?? []).filter((c) => used.has(c.id)).map((c) => {
    const tr = pick(c.category_translations, locale);
    return { id: c.id, slug: c.slug, name: tr?.name ?? c.slug, description: tr?.description ?? null, displayOrder: c.display_order };
  });
});

/** The bundles category, when it has something on sale. The menu and the home page show it only then. */
export const BUNDLES_SLUG = "bundles";
export const getBundlesCategory = async (locale: string): Promise<CategoryView | undefined> => (await getCategories(locale)).find((c) => c.slug === BUNDLES_SLUG);

/** Public availability (never exact stock). Chunked because the DB function bounds each call to 100 ids. */
export async function getStockStatus(variantIds: string[]): Promise<Map<string, StockInfo>> {
  const map = new Map<string, StockInfo>();
  const unique = [...new Set(variantIds)];
  const client = createAnonClient();
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await client.rpc("variant_stock_status", { p_variant_ids: unique.slice(i, i + 100) });
    if (error) throw new Error(`Failed to load availability: ${error.message}`);
    for (const r of data ?? []) map.set(r.variant_id, { inStock: r.in_stock, lowStock: r.low_stock, maxQty: r.max_qty });
  }
  return map;
}

/** Attaches availability to variants. A variant missing from the result is treated as unavailable. */
export async function withStock(products: ProductView[]): Promise<ProductView[]> {
  const status = await getStockStatus(products.flatMap((p) => p.variants.map((v) => v.id)));
  return products.map((p) => {
    const variants = p.variants.map((v) => ({ ...v, stock: status.get(v.id) ?? { inStock: false, lowStock: false, maxQty: 0 } }));
    return { ...p, variants, soldOut: variants.every((v) => !v.stock?.inStock) };
  });
}

export const getProductBySlug = cache(async (slug: string, locale: string): Promise<ProductView | null> => {
  const all = await getActiveProducts(locale);
  const p = all.find((x) => x.slug === slug);
  if (!p) return null;
  return (await withStock([p]))[0];
});
