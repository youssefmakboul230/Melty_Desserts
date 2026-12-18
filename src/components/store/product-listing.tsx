import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { filterAndSort, mixVariety, paginate, parseSort, SORT_KEYS } from "@/lib/store/search";
import { getActiveProducts, getCategories, withStock } from "@/server/catalog";
import { TrackEvent } from "@/components/tracking/track-event";
import { ProductGrid } from "./product-grid";

export const PAGE_SIZE = 12;
export type ListingParams = { q?: string; category?: string; sort?: string; sale?: string; page?: string; type?: string };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
export const readParams = (sp: Record<string, string | string[] | undefined>): ListingParams => ({
  q: one(sp.q)?.slice(0, 80), category: one(sp.category)?.slice(0, 80), sort: one(sp.sort), sale: one(sp.sale), page: one(sp.page), type: one(sp.type)?.slice(0, 40),
});

/** Shared by /shop and /category/[slug]. All filtering is done in the URL (GET form), so it works without JavaScript. */
export async function ProductListing({ locale, basePath, params, fixedCategorySlug, scope }: { locale: string; basePath: string; params: ListingParams; fixedCategorySlug?: string; scope?: "best" | "offers" | "new" }) {
  const t = await getTranslations({ locale, namespace: "Store" });
  const [everything, categories] = await Promise.all([getActiveProducts(locale), getCategories(locale)]);
  const all = scope === "best" ? everything.filter((p) => p.isBestSeller) : scope === "new" ? everything.filter((p) => p.isNew) : everything;

  const slug = fixedCategorySlug ?? params.category;
  const category = slug ? categories.find((c) => c.slug === slug) : undefined;
  const sort = params.sort ? parseSort(params.sort) : scope === "new" ? "newest" : "featured";
  const onSale = scope === "offers" || params.sale === "1";
  // Inside a category, products are also grouped by shape (filled bar, mini bar, hearts…).
  const shapes = new Map<string, string>();
  if (category) for (const p of all) {
    const name = p.facts.find((f) => f.kind === "SHAPE")?.value;
    if (name && p.shapeId && p.categoryIds.includes(category.id)) shapes.set(p.shapeId, name);
  }
  const type = params.type && shapes.has(params.type) ? params.type : undefined;
  const sorted = filterAndSort(type ? all.filter((p) => p.shapeId === type) : all, { q: params.q, categoryId: category?.id, sort, onSale });
  // The all-products shop page (no search, no category, default order) opens with a mix of every kind instead of one long run of bars.
  const mixed = !scope && !category && !params.q?.trim() && !params.sort && !onSale && !type;
  const rows = mixed ? mixVariety(sorted) : sorted;
  const pg = paginate(rows, Number(params.page), PAGE_SIZE);
  const visible = await withStock(pg.items);

  const qs = (over: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    const merged: Record<string, string | undefined> = { q: params.q, category: fixedCategorySlug ? undefined : params.category, sort: sort === (scope === "new" ? "newest" : "featured") ? undefined : sort, sale: onSale && scope !== "offers" ? "1" : undefined, type, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) sp.set(k, v);
    const s = sp.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtersActive = !!(params.q || (!fixedCategorySlug && category) || (onSale && scope !== "offers") || sort !== (scope === "new" ? "newest" : "featured"));
  const field = "h-11 rounded-full border border-plum/20 bg-cream px-4 text-sm outline-none focus:border-plum focus:ring-2 focus:ring-plum/20";

  return (
    <div className="space-y-8">
      {params.q?.trim() && <TrackEvent name="Search" once={params.q.trim()} params={{ search_string: params.q.trim().slice(0, 80), content_type: "product" }} />}
      <form method="get" action={`/${locale}${basePath}`} role="search" aria-label={t("shop.searchLabel")} className="flex flex-wrap items-end gap-3 rounded-3xl bg-white p-4 shadow-sm shadow-plum/5 ring-1 ring-plum/5">
        <label className="min-w-56 flex-1 text-sm font-medium">
          <span className="mb-1 block">{t("shop.searchLabel")}</span>
          <input type="search" name="q" defaultValue={params.q ?? ""} maxLength={80} placeholder={t("shop.searchPlaceholder")} className={`${field} w-full`} />
        </label>
        {!fixedCategorySlug && category && <input type="hidden" name="category" value={category.slug} />}
        <label className="text-sm font-medium">
          <span className="mb-1 block">{t("shop.sortBy")}</span>
          <select name="sort" defaultValue={sort} className={field}>{SORT_KEYS.map((k) => <option key={k} value={k}>{t(`shop.sort.${k}`)}</option>)}</select>
        </label>
        {scope !== "offers" && <label className="flex h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" name="sale" value="1" defaultChecked={onSale} className="h-5 w-5 accent-plum" />{t("shop.onSale")}</label>}
        <button className="h-11 rounded-full bg-plum px-6 font-semibold text-blush transition hover:bg-plum-700">{t("shop.apply")}</button>
        {filtersActive && <Link href={basePath} className="h-11 content-center text-sm underline underline-offset-4">{t("shop.reset")}</Link>}
      </form>

      {!fixedCategorySlug && categories.length > 0 && (
        <nav aria-label={t("shop.category")} className="-mx-1 flex flex-wrap gap-2">
          <Link href={qs({ category: undefined, page: undefined })} aria-current={!category ? "page" : undefined} className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${!category ? "border-plum bg-plum text-blush" : "border-plum/20 bg-white hover:border-plum"}`}>{t("shop.allCategories")}</Link>
          {categories.map((c) => (
            <Link key={c.id} href={qs({ category: c.slug, page: undefined })} aria-current={category?.id === c.id ? "page" : undefined} className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${category?.id === c.id ? "border-plum bg-plum text-blush" : "border-plum/20 bg-white hover:border-plum"}`}>{c.name}</Link>
          ))}
        </nav>
      )}

      {shapes.size > 1 && (
        <nav aria-label={t("shop.type")} className="flex flex-wrap gap-2">
          {[[undefined, t("shop.allTypes")] as const, ...shapes].map(([id, name]) => (
            <Link key={id ?? "all"} href={qs({ type: id, page: undefined })} aria-current={type === id ? "page" : undefined} className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${type === id ? "border-plum bg-plum text-blush" : "border-plum/20 bg-white hover:border-plum"}`}>{name}</Link>
          ))}
        </nav>
      )}

      <p role="status" className="text-sm text-plum-500">{t("shop.results", { count: pg.total })}</p>

      {visible.length === 0 ? (
        <div className="space-y-2 py-16 text-center">
          <h2 className="font-display text-2xl font-semibold">{t("shop.noResults")}</h2>
          <p className="text-plum-300">{t("shop.noResultsHint")}</p>
        </div>
      ) : (
        <ProductGrid products={visible} locale={locale} priorityCount={4} />
      )}

      {pg.pages > 1 && (
        <nav aria-label={t("shop.pagination")} className="flex items-center justify-center gap-4 pt-4">
          {pg.page > 1 ? <Link href={qs({ page: String(pg.page - 1) })} rel="prev" className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold hover:bg-plum hover:text-blush">{t("shop.prev")}</Link> : <span />}
          <span className="text-sm tabular-nums">{t("shop.page", { page: pg.page, pages: pg.pages })}</span>
          {pg.page < pg.pages ? <Link href={qs({ page: String(pg.page + 1) })} rel="next" className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold hover:bg-plum hover:text-blush">{t("shop.next")}</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
