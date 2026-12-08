"use server";
import { z } from "zod";
import { createAnonClient, productImageUrl } from "@/lib/supabase/anon";
import { lineKey } from "@/lib/store/cart-core";
import { isOnSale, lineTotal, subtotal, unitPrice } from "@/lib/store/pricing";
import { getStockStatus } from "@/server/catalog";
import { getActiveOffers, offerPercentFor } from "@/server/offers";

export type CartLineView = {
  key: string; choices: string | null; variantId: string; productSlug: string; name: string; label: string | null; image: string | null;
  unit: number; listPrice: number; onSale: boolean; qty: number; maxQty: number; lineTotal: number;
  available: boolean; adjusted: boolean;
};
export type CartView = { lines: CartLineView[]; subtotal: number; hasIssues: boolean };

const input = z.object({
  locale: z.enum(["en", "ar"]),
  items: z.array(z.object({ variantId: z.uuid(), qty: z.number().int().min(1).max(99), picks: z.array(z.uuid()).max(100).optional() })).max(50),
});

/**
 * Prices a cart from the database. The browser only sends {variantId, qty}; every price, name, availability and
 * total shown to the customer comes from here, and checkout (Milestone 4) re-validates everything again.
 */
export async function getCartViewAction(raw: unknown): Promise<CartView> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { lines: [], subtotal: 0, hasIssues: false };
  const { locale, items } = parsed.data;
  if (items.length === 0) return { lines: [], subtotal: 0, hasIssues: false };

  const ids = items.map((i) => i.variantId);
  const { data, error } = await createAnonClient()
    .from("product_variants")
    .select(`id, product_id, label_en, label_ar, price, sale_price, is_active,
      products!inner (slug, status, pieces, mix_shape_ids, product_translations (locale, name), product_images (storage_path, is_primary, display_order), product_categories (category_id))`)
    .in("id", ids);
  if (error) throw new Error("Could not load your cart");
  const stock = await getStockStatus(ids);
  const offers = await getActiveOffers();
  const byId = new Map((data ?? []).map((v) => [v.id, v]));
  const pickIds = [...new Set(items.flatMap((i) => i.picks ?? []))];
  const picked = pickIds.length
    ? await createAnonClient().from("products").select("id, shape_id, status, product_translations (locale, name), product_variants (id, is_active)").in("id", pickIds.slice(0, 200))
    : { data: [], error: null };
  if (picked.error) throw new Error("Could not load your cart");
  const pieceById = new Map((picked.data ?? []).map((p) => [p.id, p]));
  const pieceStock = await getStockStatus((picked.data ?? []).flatMap((p) => p.product_variants.filter((x) => x.is_active).map((x) => x.id)));
  const hasStock = (p: { product_variants: { id: string }[] }) => p.product_variants.some((x) => pieceStock.get(x.id)?.inStock);

  const lines: CartLineView[] = [];
  let hasIssues = false;
  for (const item of items) {
    const v = byId.get(item.variantId);
    if (!v || !v.is_active || v.products.status !== "ACTIVE" || Number(v.price) <= 0) { hasIssues = true; continue; }   // product removed/hidden: silently drop from the priced cart
    let choices: string | null = null;
    const box = v.products.mix_shape_ids ?? [];
    if (box.length > 0) {
      const pieces = (item.picks ?? []).map((id) => pieceById.get(id));
      // A box whose pieces are no longer all on sale has to be filled again.
      const size = v.products.pieces;
      const filled = size ? pieces.length === size : pieces.length >= 2 && new Set(item.picks).size === pieces.length;
      if (!filled || pieces.some((p) => !p || p.status !== "ACTIVE" || !p.shape_id || !box.includes(p.shape_id) || !hasStock(p))) { hasIssues = true; continue; }
      const counts = new Map<string, number>();
      for (const p of pieces) {
        const name = (p!.product_translations.find((t) => t.locale === locale) ?? p!.product_translations[0])?.name ?? "";
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      choices = [...counts].map(([name, n]) => (size ? `${name} ×${n}` : name)).join(locale === "ar" ? "، " : ", ");
    }
    const tr = v.products.product_translations.find((t) => t.locale === locale) ?? v.products.product_translations[0];
    const img = [...v.products.product_images].sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order)[0];
    const priced = { price: Number(v.price), salePrice: v.sale_price == null ? null : Number(v.sale_price), offerPercent: offerPercentFor(offers, v.product_id, v.products.product_categories.map((c) => c.category_id)) };
    const st = stock.get(v.id) ?? { inStock: false, lowStock: false, maxQty: 0 };
    const qty = st.inStock ? Math.min(item.qty, st.maxQty) : item.qty;
    const unit = unitPrice(priced);
    const adjusted = qty !== item.qty || !st.inStock;
    if (adjusted) hasIssues = true;
    lines.push({
      key: lineKey(item), choices, variantId: v.id, productSlug: v.products.slug, name: tr?.name ?? v.products.slug,
      label: (locale === "ar" ? v.label_ar ?? v.label_en : v.label_en ?? v.label_ar) ?? null,
      image: img ? productImageUrl(img.storage_path) : null, unit, listPrice: priced.price, onSale: isOnSale(priced),
      qty, maxQty: st.maxQty, lineTotal: st.inStock ? lineTotal(unit, qty) : 0, available: st.inStock, adjusted,
    });
  }
  return { lines, subtotal: subtotal(lines.filter((l) => l.available).map((l) => ({ unit: l.unit, qty: l.qty }))), hasIssues };
}
