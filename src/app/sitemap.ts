import type { MetadataRoute } from "next";
import { routing } from "@/i18n/routing";
import { absoluteUrl, localePath } from "@/lib/seo";
import { createAnonClient } from "@/lib/supabase/anon";

export const dynamic = "force-dynamic";

const entry = (path: string, lastModified?: string, priority = 0.7): MetadataRoute.Sitemap[number] => ({
  url: absoluteUrl(localePath(routing.defaultLocale, path)),
  lastModified: lastModified ? new Date(lastModified) : undefined,
  priority,
  alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, absoluteUrl(localePath(l, path))])) },
});

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const db = createAnonClient();
  const [products, categories] = await Promise.all([
    db.from("products").select("slug, updated_at, product_categories (category_id)").eq("status", "ACTIVE").eq("is_component", false).limit(5000),
    db.from("categories").select("id, slug, updated_at").eq("is_active", true).limit(500),
  ]);
  const used = new Set((products.data ?? []).flatMap((p) => p.product_categories.map((c) => c.category_id)));   // a category with nothing on sale has no page
  return [
    entry("", undefined, 1), entry("/shop", undefined, 0.9), entry("/offers", undefined, 0.7), entry("/best-sellers", undefined, 0.7), entry("/new", undefined, 0.7), entry("/about", undefined, 0.5), entry("/contact", undefined, 0.5),
    ...(categories.data ?? []).filter((c) => used.has(c.id)).map((c) => entry(`/category/${c.slug}`, c.updated_at, 0.8)),
    ...(products.data ?? []).map((p) => entry(`/product/${p.slug}`, p.updated_at, 0.8)),
  ];
}
