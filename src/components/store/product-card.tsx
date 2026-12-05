import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ProductView } from "@/server/catalog";
import { Price } from "./price";
import { ProductImage } from "./product-image";

export async function ProductCard({ product, locale, priority = false }: { product: ProductView; locale: string; priority?: boolean }) {
  const t = await getTranslations({ locale, namespace: "Store.common" });
  const img = product.images[0];
  const multi = product.variants.length > 1 && new Set(product.variants.map((v) => v.unit)).size > 1;
  const badge = product.soldOut ? t("soldOut") : product.onSale ? t("off", { percent: product.maxDiscount }) : product.isBestSeller ? t("bestSeller") : product.isNew ? t("new") : null;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-3xl bg-white shadow-sm shadow-plum/5 ring-1 ring-plum/5 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-plum/15 focus-within:-translate-y-1">
      <div className="relative aspect-square overflow-hidden">
        <ProductImage url={img?.url} alt={img?.alt ?? product.name} priority={priority} placeholderLabel={t("noImage")}
          className={`h-full w-full transition duration-500 group-hover:scale-[1.04] ${product.soldOut ? "opacity-60 grayscale" : ""}`} />
        {badge && (
          <span className={`absolute start-3 top-3 rounded-full px-3 py-1 text-xs font-semibold ${product.soldOut ? "bg-white text-plum shadow" : product.onSale ? "bg-gold text-white" : "bg-plum text-blush"}`}>{badge}</span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="font-display text-lg font-semibold leading-snug">
          <Link href={`/product/${product.slug}`} className="after:absolute after:inset-0" aria-label={t("viewProduct", { name: product.name })}>
            {product.name}
          </Link>
        </h3>
        <div className="mt-auto"><Price unit={product.fromPrice} list={product.onSale && !multi ? product.fromListPrice : undefined} locale={locale} from={multi} fromLabel={t("from")} /></div>
      </div>
    </article>
  );
}
