import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { StockForm } from "@/components/admin/stock-form";
import { ErpFlash } from "@/components/admin/erp-flash";
import { PhotoUploader } from "@/components/admin/photo-uploader";
import { ProductSwitch } from "@/components/admin/sale-switch";
import { ProductSizes } from "@/components/admin/product-sizes";
import { Link } from "@/i18n/navigation";
import { getProductEdit, listCategoryOptions, listMenuOptions } from "@/server/admin-catalog";
import { requireStaffPage } from "@/server/auth";
import { deleteProductAction, moveImageAction, removeImageAction, saveProductAction, setPrimaryImageAction } from "@/server/erp-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";

export default async function ProductPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale, id } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "catalog.view");
  const t = await getTranslations({ locale, namespace: "Admin.catalog" });
  const canManage = permissions.includes("catalog.manage");
  const canCost = permissions.includes("finance.manage"); const showCost = permissions.includes("finance.view");
  const [p, cats, menu] = await Promise.all([getProductEdit(id, showCost), listCategoryOptions(locale), listMenuOptions()]);
  if (!p) notFound();
  const title = p.tr[locale === "ar" ? "ar" : "en"].name || p.tr.en.name || p.slug;
  const stock = p.variants.reduce((n, v) => n + (v.quantity ?? 0), 0);
  const checks = [
    { ok: p.variants.some((v) => v.active && v.price > 0), label: t("ready.price") },
    { ok: p.images.length > 0, label: t("ready.photo") },
    { ok: !!(p.tr.en.ingredients || p.tr.ar.ingredients), label: t("ready.ingredients") },
    { ok: stock > 0, label: t("ready.stock") },
  ];
  const sizeLabels = { en: t("sizes.en"), ar: t("sizes.ar"), sell: t("sizes.sell"), price: t("price"), sale: t("sizes.sale"), cost: t("cost"), margin: t("sizes.margin"), weight: t("sizes.weight"), stock: t("sizes.stock"), remove: t("sizes.remove"), save: t("sizes.save"), confirmRemove: t("sizes.confirmRemove"), hint: t("sizes.hint"), costHint: t("sizes.costHint"), addTitle: t("sizes.addTitle"), add: t("sizes.add"), sku: "SKU", order: t("details.order") };
  const switchLabels = { stop: t("switch.stop"), start: t("switch.start"), sizes: t("switch.sizes"), errors: { forbidden: t("switch.errors.forbidden"), nosize: t("switch.errors.nosize"), lastsize: t("switch.errors.lastsize"), failed: t("switch.errors.failed") } };
  const ro = !canManage;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-widest text-plum-500">{t("title")} · {t("product")}</p>
          <h1 className="text-3xl font-bold">{title}</h1>
          <p className="text-sm text-plum-500" dir="ltr">{p.slug} · {t(`statuses.${p.status}`)}</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {canManage && p.status !== "ARCHIVED" && <ProductSwitch id={p.id} name={title} active={p.status === "ACTIVE"} labels={switchLabels} />}
          <Link href="/admin/catalog" className="inline-flex min-h-11 items-center rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("allProducts")}</Link>
        </div>
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      {p.status === "INACTIVE" && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm">{t("draftBanner")}</p>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <section className={card} aria-labelledby="h-sizes">
            <h2 id="h-sizes" className="text-xl font-bold">{t("sizes.title")}</h2>
            <ProductSizes productId={p.id} locale={locale} rows={p.variants} showCost={showCost} canCost={canCost} canManage={canManage} labels={sizeLabels} />
          </section>

          <section className={card} aria-labelledby="h-photos">
            <h2 id="h-photos" className="text-xl font-bold">{t("photos.title")}</h2>
            <p className="text-sm text-plum-500">{t("photos.lead")}</p>
            {p.images.length === 0 ? <p className="rounded-2xl bg-cream p-6 text-center text-sm text-plum-500">{t("photos.none")}</p> : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {p.images.map((i, n) => (
                  <li key={i.id} className="space-y-2 rounded-2xl border border-plum/10 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={i.url} alt="" className="aspect-square w-full rounded-xl object-cover" />
                    {canManage && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {i.primary ? <span className="rounded-full bg-plum px-3 py-1 font-semibold text-blush">{t("photos.main")}</span> : (
                          <form action={setPrimaryImageAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="image" value={i.id} /><button className="rounded-full border border-plum px-3 py-1 font-semibold">{t("photos.makeMain")}</button></form>
                        )}
                        {n > 0 && <form action={moveImageAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="image" value={i.id} /><button className="rounded-full border border-plum/30 px-3 py-1 font-semibold">{t("photos.earlier")}</button></form>}
                        <form action={removeImageAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="image" value={i.id} /><button className="rounded-full border border-red-300 px-3 py-1 font-semibold text-red-800">{t("photos.remove")}</button></form>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canManage && <PhotoUploader productId={p.id} labels={{ choose: t("photos.choose"), uploading: t("photos.uploading"), tooBig: t("photos.tooBig"), badType: t("photos.badType"), failed: t("photos.failed"), done: t("photos.done") }} />}
          </section>

          <form action={saveProductAction} className={card} aria-labelledby="h-details">
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={p.id} />
            <h2 id="h-details" className="text-xl font-bold">{t("details.title")}</h2>
            <fieldset disabled={ro} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {(["en", "ar"] as const).map((l) => (
                  <div key={l} className="space-y-3" dir={l === "ar" ? "rtl" : "ltr"}>
                    <p className="text-sm font-bold">{l === "en" ? "English" : "العربية"}</p>
                    <label className="flex flex-col gap-1.5 text-sm font-medium">{t("details.name")}<input name={`${l}_name`} defaultValue={p.tr[l].name} required maxLength={200} className={input} /></label>
                    <label className="flex flex-col gap-1.5 text-sm font-medium">{t("details.description")}<textarea name={`${l}_description`} defaultValue={p.tr[l].description} rows={4} maxLength={4000} className={input} /></label>
                    <label className="flex flex-col gap-1.5 text-sm font-medium">{t("details.ingredients")}<textarea name={`${l}_ingredients`} defaultValue={p.tr[l].ingredients} rows={2} maxLength={2000} className={input} /></label>
                    <label className="flex flex-col gap-1.5 text-sm font-medium">{t("details.allergens")}<input name={`${l}_allergens`} defaultValue={p.tr[l].allergens} maxLength={1000} className={input} /></label>
                    <label className="flex flex-col gap-1.5 text-sm font-medium">{t("details.storage")}<input name={`${l}_storage`} defaultValue={p.tr[l].storage} maxLength={1000} className={input} /></label>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {([["chocolate", "CHOCOLATE"], ["filling", "FILLING"], ["nut", "NUT"], ["shape", "SHAPE"]] as const).map(([name, kind]) => (
                  <label key={name} className="flex flex-col gap-1.5 text-sm font-medium">{t(`options.${kind}`)}
                    <select name={name} defaultValue={p.options[name]} className={input}><option value="">—</option>{menu.filter((o) => o.kind === kind).map((o) => <option key={o.id} value={o.id}>{locale === "ar" ? o.nameAr : o.nameEn}</option>)}</select>
                  </label>
                ))}
              </div>
              <div className="space-y-3 rounded-2xl bg-cream p-4">
                <label className="flex max-w-xs flex-col gap-1.5 text-sm font-medium">{t("pack.pieces")}<input name="pieces" type="number" min={1} max={100} defaultValue={p.pieces ?? ""} className={input} /></label>
                <p className="text-sm font-medium">{t("pack.mix")}</p>
                <div className="flex flex-wrap gap-2">{menu.filter((o) => o.kind === "SHAPE").map((o) => <label key={o.id} className="flex items-center gap-2 rounded-full border border-plum/20 bg-white px-4 py-2 text-sm"><input type="checkbox" name="mix_shape" value={o.id} defaultChecked={p.mixShapeIds.includes(o.id)} className="accent-plum" />{locale === "ar" ? o.nameAr : o.nameEn}</label>)}</div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="flex flex-col gap-1.5 text-sm font-medium">{t("status")}
                  <select key={p.status} name="status" defaultValue={p.status} className={input}>{["ACTIVE", "INACTIVE", "ARCHIVED"].map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}</select>
                </label>
                <label className="flex items-center gap-3 pt-7 text-sm font-medium"><input type="checkbox" name="featured" defaultChecked={p.featured} className="h-5 w-5 accent-plum" />{t("details.featured")}</label>
                <label className="flex items-center gap-3 pt-7 text-sm font-medium"><input type="checkbox" name="best" defaultChecked={p.bestSeller} className="h-5 w-5 accent-plum" />{t("details.bestSeller")}</label>
                <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" name="is_new" defaultChecked={p.isNew} className="h-5 w-5 accent-plum" />{t("details.isNew")}</label>
                <label className="flex flex-col gap-1.5 text-sm font-medium">{t("details.order")}<input name="order" type="number" min={0} max={9999} defaultValue={p.displayOrder} className={input} /></label>
              </div>
              {cats.length > 0 && (
                <div className="space-y-2"><p className="text-sm font-medium">{t("categories")}</p>
                  <div className="flex flex-wrap gap-2">{cats.map((c) => <label key={c.id} className="flex items-center gap-2 rounded-full border border-plum/20 px-4 py-2 text-sm"><input type="checkbox" name="category" value={c.id} defaultChecked={p.categoryIds.includes(c.id)} className="accent-plum" />{c.name}</label>)}</div>
                </div>
              )}
            </fieldset>
            {canManage && <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("details.save")}</button>}
          </form>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-6">
          <section className={card} aria-labelledby="h-ready">
            <h2 id="h-ready" className="text-lg font-bold">{t("ready.title")}</h2>
            <ul className="space-y-2 text-sm">
              {checks.map((c) => <li key={c.label} className="flex items-center gap-2"><span aria-hidden="true" className={`grid h-5 w-5 place-items-center rounded-full text-xs font-bold ${c.ok ? "bg-green-700 text-white" : "border border-plum/30"}`}>{c.ok ? "✓" : ""}</span><span className={c.ok ? "" : "text-plum-500"}>{c.label}</span></li>)}
            </ul>
          </section>
          <section className={card} aria-labelledby="h-stock">
            <h2 id="h-stock" className="text-lg font-bold">{t("stockCard.title")}</h2>
            <p className="text-3xl font-bold tabular-nums">{stock}</p>
            <ul className="space-y-3 text-sm">{p.variants.map((v) => (
              <li key={v.id} className="space-y-1">
                <p className="flex justify-between gap-2 text-plum-500"><span>{(locale === "ar" ? v.labelAr || v.labelEn : v.labelEn || v.labelAr) || v.sku}</span><span className={`tabular-nums ${v.quantity === 0 ? "font-semibold text-red-700" : ""}`}>{v.quantity === 0 ? t("stockCard.isOut") : v.quantity ?? "—"}</span></p>
                {permissions.includes("inventory.manage") && v.quantity !== null && <StockForm locale={locale} variantId={v.id} quantity={v.quantity} back={`catalog/${p.id}`} labels={{ qty: t("stockCard.have"), save: t("stockCard.save"), out: t("stockCard.out") }} />}
              </li>
            ))}</ul>
            {permissions.includes("inventory.view") && <Link href="/admin/inventory" className="inline-block rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("stockCard.manage")}</Link>}
          </section>
          {canManage && (
            <section className={card} aria-labelledby="h-del">
              <h2 id="h-del" className="text-lg font-bold">{t("delete.title")}</h2>
              <p className="text-sm text-plum-500">{p.hasOrders ? t("delete.hasOrders") : t("delete.lead")}</p>
              {!p.hasOrders && (
                <form action={deleteProductAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={p.id} />
                  <ConfirmButton message={t("delete.confirm")} className="rounded-full border border-red-300 px-5 py-2 text-sm font-semibold text-red-800 hover:bg-red-50">{t("delete.button")}</ConfirmButton>
                </form>
              )}
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
