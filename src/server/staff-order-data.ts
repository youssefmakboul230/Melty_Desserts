import "server-only";
import { createAdminClient } from "@/server/supabase-admin";

export type SellableVariant = { id: string; name: string; stock: number; box: { size: number; choices: { id: string; name: string }[] } | null };

/** Sizes staff can put on a manual order: active sizes of active products, with today's stock. Check permission first. */
export async function sellableVariants(locale: string): Promise<SellableVariant[]> {
  const db = createAdminClient();
  const pieces = await db.from("products").select("id, shape_id, mix_shape_ids, display_order, product_translations(locale, name)").eq("status", "ACTIVE").order("display_order").limit(1000);
  if (pieces.error) throw new Error(`Failed to load products: ${pieces.error.message}`);
  const { data, error } = await db.from("product_variants")
    .select("id, label_en, label_ar, display_order, inventory(quantity), products!inner(status, pieces, mix_shape_ids, product_translations(locale, name))")
    .eq("is_active", true).gt("price", 0).eq("products.status", "ACTIVE").order("display_order").limit(1000);
  if (error) throw new Error(`Failed to load products: ${error.message}`);
  return (data ?? []).map((v) => {
    const product = (Array.isArray(v.products) ? v.products[0] : v.products) as { pieces: number | null; mix_shape_ids: string[]; product_translations: { locale: string; name: string }[] };
    const box = product.mix_shape_ids.length && product.pieces ? {
      size: product.pieces,
      choices: (pieces.data ?? []).filter((p) => !p.mix_shape_ids.length && p.shape_id && product.mix_shape_ids.includes(p.shape_id))
        .map((p) => ({ id: p.id, name: (p.product_translations.find((n) => n.locale === locale) ?? p.product_translations[0])?.name ?? "" })),
    } : null;
    const names = product.product_translations;
    const name = names.find((n) => n.locale === locale)?.name ?? names[0]?.name ?? "";
    const label = locale === "ar" ? v.label_ar ?? v.label_en : v.label_en ?? v.label_ar;
    const inventory = Array.isArray(v.inventory) ? v.inventory[0] : v.inventory;
    return { id: v.id, name: label ? `${name} · ${label}` : name, stock: Number(inventory?.quantity ?? 0), box };
  }).sort((a, b) => a.name.localeCompare(b.name, locale));
}
