import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { createBundleAction } from "@/server/finance-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
type Tr = { locale: string; name: string };
type V = { id: string; label_en: string | null; label_ar: string | null; is_active: boolean; products: { id: string; status: string; product_translations: Tr[] } | null };

export default async function BundlesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "catalog.manage");
  const t = await getTranslations({ locale, namespace: "Admin.bundles" });
  const db = await staffDb();
  const l = locale === "ar" ? "ar" : "en";
  const [vs, bs] = await Promise.all([
    db.from("product_variants").select("id, label_en, label_ar, is_active, products(id, status, product_translations(locale, name))").eq("is_active", true).limit(500),
    db.from("bundle_items").select("bundle_product_id, quantity, variant_id"),
  ]);
  const bundleIds = new Set((bs.data ?? []).map((b) => b.bundle_product_id as string));
  const label = (v: V) => { const tr = v.products?.product_translations ?? []; const n = (tr.find((x) => x.locale === l) ?? tr[0])?.name ?? ""; const lab = l === "ar" ? v.label_ar ?? v.label_en : v.label_en ?? v.label_ar; return lab ? `${n} — ${lab}` : n; };
  const all = (vs.data ?? []) as unknown as V[];
  const options = all.filter((v) => v.products && !bundleIds.has(v.products.id) && v.products.status !== "ARCHIVED").map((v) => ({ id: v.id, text: label(v) })).sort((a, b) => a.text.localeCompare(b.text));
  const existing = [...bundleIds].map((id) => {
    const v = all.find((x) => x.products?.id === id);
    const tr = v?.products?.product_translations ?? [];
    return { id, name: (tr.find((x) => x.locale === l) ?? tr[0])?.name ?? id, status: v?.products?.status ?? "INACTIVE", parts: (bs.data ?? []).filter((b) => b.bundle_product_id === id) };
  });
  // Names for bundles come from their own translations
  const { data: bp } = bundleIds.size ? await db.from("products").select("id, status, product_translations(locale, name), product_variants(price)").in("id", [...bundleIds]) : { data: [] };
  const shown = (bp ?? []).map((p) => { const tr = (p.product_translations ?? []) as Tr[]; return { id: p.id as string, name: (tr.find((x) => x.locale === l) ?? tr[0])?.name ?? "", status: p.status as string, price: Number((p.product_variants as { price: number }[])?.[0]?.price ?? 0), parts: existing.find((e) => e.id === p.id)?.parts.length ?? 0 }; });
  const money = (v: number) => formatMoney(v, l);
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <section className="space-y-4 rounded-3xl bg-white p-6">
          <h2 className="text-xl font-bold">{t("list")}</h2>
          {shown.length === 0 ? <p className="text-sm text-plum-500">{t("none")}</p> : (
            <ul className="divide-y divide-plum/10 text-sm">
              {shown.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div><p className="font-semibold">{b.name}</p><p className="text-xs text-plum-500">{t("items", { n: b.parts })} · {t(`statuses.${b.status}`)}</p></div>
                  <div className="flex items-center gap-3"><span className="font-bold tabular-nums">{money(b.price)}</span><Link prefetch={false} href={`/admin/catalog/${b.id}`} className="rounded-full border border-plum px-4 py-1.5 text-xs font-semibold">{t("edit")}</Link></div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <form action={createBundleAction} className="space-y-3 rounded-3xl bg-white p-6">
          <input type="hidden" name="locale" value={locale} />
          <h2 className="text-lg font-bold">{t("new")}</h2>
          <p className="text-xs text-plum-500">{t("how")}</p>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("nameEn")}<input name="name_en" required maxLength={200} className={input} dir="ltr" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("nameAr")}<input name="name_ar" required maxLength={200} className={input} dir="rtl" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("price")}<input name="price" type="number" step="0.01" min="0" required inputMode="decimal" className={input} /></label>
          <p className="text-sm font-semibold">{t("contents")}</p>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="grid grid-cols-[1fr_4.5rem] gap-2">
              <select name={`variant_${i}`} aria-label={`${t("pick")} ${i}`} className={input} defaultValue=""><option value="">—</option>{options.map((o) => <option key={o.id} value={o.id}>{o.text}</option>)}</select>
              <input name={`qty_${i}`} type="number" min="1" max="99" defaultValue="1" aria-label={`${t("qty")} ${i}`} className={input} />
            </div>
          ))}
          <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("create")}</button>
        </form>
      </div>
    </>
  );
}
