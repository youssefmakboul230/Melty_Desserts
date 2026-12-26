import "server-only";
import { createAnonClient, productImageSourceUrl } from "@/lib/supabase/anon";
import type { CatalogProduct } from "@/lib/shopify/products-csv";
import { CATALOG_LIMIT } from "@/server/catalog";

type Tr = { locale: string; name: string; description: string | null };

/** The live catalog (active products only, as the public sees it) in the shape the Shopify CSV builder takes. */
export async function loadCatalogForShopify(): Promise<CatalogProduct[]> {
  const db = createAnonClient();
  const [{ data: products, error }, { data: cats, error: catErr }] = await Promise.all([
    db.from("products").select(`slug, display_order, is_best_seller, is_new,
      product_translations (locale, name, description),
      product_variants (sku, label_en, label_ar, price, sale_price, weight_grams, is_active, display_order),
      product_images (storage_path, display_order, is_primary),
      product_categories (category_id)`).eq("status", "ACTIVE").order("display_order").limit(CATALOG_LIMIT),
    db.from("categories").select("id, slug, display_order").order("display_order"),
  ]);
  if (error || catErr) throw new Error(`Failed to load the catalog: ${(error ?? catErr)!.message}`);
  const catOrder = new Map((cats ?? []).map((c) => [c.id, c]));
  return (products ?? []).map((p) => {
    const tr = (l: string) => (p.product_translations as Tr[]).find((t) => t.locale === l);
    const category = (p.product_categories as { category_id: string }[])
      .map((c) => catOrder.get(c.category_id)).filter(Boolean).sort((a, b) => a!.display_order - b!.display_order)[0]?.slug ?? null;
    return {
      slug: p.slug,
      category,
      nameEn: tr("en")?.name ?? tr("ar")?.name ?? p.slug,
      nameAr: tr("ar")?.name ?? null,
      descriptionEn: tr("en")?.description ?? null,
      descriptionAr: tr("ar")?.description ?? null,
      variants: [...p.product_variants].filter((v) => v.is_active).sort((a, b) => a.display_order - b.display_order || Number(a.price) - Number(b.price))
        .map((v) => ({ sku: v.sku, labelEn: v.label_en, labelAr: v.label_ar, price: Number(v.price), salePrice: v.sale_price == null ? null : Number(v.sale_price), weightGrams: v.weight_grams })),
      imageUrls: [...p.product_images].sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order).map((i) => productImageSourceUrl(i.storage_path)),
      tags: [p.is_best_seller ? "best-seller" : null, p.is_new ? "new" : null].filter(Boolean) as string[],
    };
  }).filter((p) => p.variants.length > 0);
}
