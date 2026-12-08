import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { saveContentAction } from "@/server/site-admin-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";
type Json = Record<string, unknown>;

export default async function ContentPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "content.manage");
  const t = await getTranslations({ locale, namespace: "Admin.content" });
  const db = await staffDb();
  const [rows, products] = await Promise.all([
    db.from("website_content").select("key, content, is_active"),
    db.from("products").select("id, slug, product_translations(locale, name)").eq("status", "ACTIVE").order("display_order").limit(300),
  ]);
  const content = new Map(((rows.data ?? []) as { key: string; content: Json; is_active: boolean }[]).map((r) => [r.key, r]));
  const val = (key: string, lang: string, name: string) => String((content.get(key)?.content?.[lang] as Json | undefined)?.[name] ?? "");
  const slider = (content.get("home.hero_slider")?.content ?? {}) as { mode?: string; product_ids?: string[]; interval_seconds?: number };
  const list = ((products.data ?? []) as { id: string; slug: string; product_translations: { locale: string; name: string }[] }[]).map((p) => ({
    id: p.id, name: p.product_translations.find((x) => x.locale === locale)?.name ?? p.product_translations[0]?.name ?? p.slug,
  }));

  const pair = (key: string, fields: { name: string; max: number; rows?: number }[]) => (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {(["en", "ar"] as const).map((l) => (
        <div key={l} className="space-y-3" dir={l === "ar" ? "rtl" : "ltr"}>
          <p className="text-sm font-bold">{l === "en" ? "English" : "العربية"}</p>
          {fields.map((x) => (
            <label key={x.name} className="flex flex-col gap-1.5 text-sm font-medium">{t(`fields.${x.name}`)}
              {x.rows ? <textarea name={`${l}_${x.name}`} rows={x.rows} maxLength={x.max} defaultValue={val(key, l, x.name)} className={input} />
                : <input name={`${l}_${x.name}`} maxLength={x.max} defaultValue={val(key, l, x.name)} className={input} />}
            </label>
          ))}
        </div>
      ))}
    </div>
  );
  const form = (section: string, children: React.ReactNode) => (
    <form action={saveContentAction} className={card}>
      <input type="hidden" name="locale" value={locale} /><input type="hidden" name="section" value={section} />
      <div><h2 className="text-xl font-bold">{t(`${section}.title`)}</h2><p className="text-sm text-plum-500">{t(`${section}.lead`)}</p></div>
      {children}
      <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("save")}</button>
    </form>
  );
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      {form("hero", pair("home.hero", [{ name: "title", max: 120 }, { name: "subtitle", max: 300, rows: 3 }, { name: "cta", max: 40 }]))}
      {form("slider", (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("slider.mode")}
              <select name="mode" defaultValue={slider.mode ?? "featured"} className={input}><option value="featured">{t("slider.featured")}</option><option value="manual">{t("slider.manual")}</option></select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("slider.seconds")}<input name="seconds" type="number" min={3} max={10} defaultValue={slider.interval_seconds ?? 4} className={input} /></label>
          </div>
          <fieldset className="space-y-2"><legend className="text-sm font-medium">{t("slider.pick")}</legend>
            <div className="flex flex-wrap gap-2">{list.map((p) => <label key={p.id} className="flex items-center gap-2 rounded-full border border-plum/20 px-4 py-2 text-sm"><input type="checkbox" name="product" value={p.id} defaultChecked={slider.product_ids?.includes(p.id)} className="accent-plum" />{p.name}</label>)}</div>
          </fieldset>
        </>
      ))}
      {form("banner", (
        <>
          <label className="flex items-center gap-3 font-semibold"><input type="checkbox" name="active" defaultChecked={content.get("home.offers_banner")?.is_active} className="h-5 w-5 accent-plum" />{t("banner.show")}</label>
          <label className="flex max-w-xs flex-col gap-1.5 text-sm font-medium">{t("banner.link")}
            <select name="href" defaultValue={val("home.offers_banner", "en", "href") || "/offers"} className={input}>{["/offers", "/shop", "/best-sellers", "/new"].map((h) => <option key={h} value={h}>{t(`banner.links.${h.slice(1)}`)}</option>)}</select>
          </label>
          {pair("home.offers_banner", [{ name: "title", max: 120 }, { name: "body", max: 300, rows: 2 }, { name: "cta", max: 40 }])}
        </>
      ))}
      {form("about", pair("site.about", [{ name: "title", max: 120 }, { name: "body", max: 4000, rows: 8 }]))}
      {form("footer", pair("site.footer", [{ name: "about", max: 200, rows: 2 }]))}
    </>
  );
}
