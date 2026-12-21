import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ProductView } from "@/server/catalog";
import { Price } from "./price";
import { ProductImage } from "./product-image";

export async function ProductCard({ product, locale, priority = false }: { product: ProductView; locale: string; priority?: boolean }) {
  const t = await getTranslations({ locale, namespace: "Store.common" });
  const img = product.images[0];
  const sellable = product.variants.filter((v) => v.priced);
  const multi = sellable.length > 1 && new Set(sellable.map((v) => v.unit)).size > 1;
  // Old price, new price and percentage always describe the same size: the cheapest one.
  const cheapest = sellable.find((v) => v.unit === product.fromPrice);
  const soldOut = product.priced && !!product.soldOut;
  const badge = soldOut ? t("soldOut") : product.onSale ? t("offer") : product.isBestSeller ? t("bestSeller") : product.isNew ? t("new") : null;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-3xl bg-white shadow-sm shadow-plum/5 ring-1 ring-plum/5 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-plum/15 focus-within:-translate-y-1">
      <div className="relative aspect-square overflow-hidden">
        <ProductImage url={img?.url} alt={img?.alt ?? product.name} priority={priority} placeholderLabel={t("noImage")}
          className={`h-full w-full transition duration-500 group-hover:scale-[1.04] ${soldOut ? "opacity-60 grayscale" : ""}`} />
        {badge && (
          <span className={`absolute start-3 top-3 rounded-full px-3 py-1 text-xs font-semibold ${soldOut ? "bg-white text-plum shadow" : product.onSale ? "bg-gold text-white" : "bg-plum text-blush"}`}>{badge}</span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="font-display text-lg font-semibold leading-snug">
          <Link prefetch={false} href={`/product/${product.slug}`} className="after:absolute after:inset-0" aria-label={t("viewProduct", { name: product.name })}>
            {product.name}
          </Link>
        </h3>
        {product.pieces && <p className="text-sm text-plum-500">{product.packGrams ? t("packWeight", { n: product.pieces, grams: product.packGrams }) : t("pack", { n: product.pieces })}</p>}
        <div className="mt-auto">
          {product.priced
            ? <Price unit={product.fromPrice} list={cheapest?.onSale ? cheapest.price : undefined} off={cheapest?.onSale ? t("off", { percent: cheapest.discountPercent }) : undefined} locale={locale} from={multi} fromLabel={t("from")} />
            : <p className="text-sm font-semibold text-plum-500">{t("priceSoon")}</p>}
        </div>
      </div>
    </article>
  );
}
