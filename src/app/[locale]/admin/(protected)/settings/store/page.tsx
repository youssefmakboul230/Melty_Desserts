import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { saveStoreAction } from "@/server/site-admin-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";

export default async function StorePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "settings.view");
  const canManage = permissions.includes("settings.manage");
  const t = await getTranslations({ locale, namespace: "Admin.store" });
  const { data } = await (await staffDb()).from("business_settings").select("key, value").in("key", ["store_availability", "contact", "policies"]);
  const m = new Map(((data ?? []) as { key: string; value: Record<string, unknown> }[]).map((r) => [r.key, r.value]));
  const v = (key: string, name: string) => String(m.get(key)?.[name] ?? "");
  const text = (key: string, name: string, max: number, o: { rows?: number; dir?: "ltr" | "rtl"; type?: string } = {}) => (
    <label key={name} className="flex flex-col gap-1.5 text-sm font-medium">{t(`fields.${name}`)}
      {o.rows ? <textarea name={name} rows={o.rows} maxLength={max} dir={o.dir} defaultValue={v(key, name)} className={input} />
        : <input name={name} type={o.type ?? "text"} maxLength={max} dir={o.dir} defaultValue={v(key, name)} className={`${input} text-start`} />}
    </label>
  );
  const form = (part: string, children: React.ReactNode) => (
    <form action={saveStoreAction} className={card}>
      <input type="hidden" name="locale" value={locale} /><input type="hidden" name="part" value={part} />
      <div><h2 className="text-xl font-bold">{t(`${part}.title`)}</h2><p className="text-sm text-plum-500">{t(`${part}.lead`)}</p></div>
      <fieldset disabled={!canManage} className="space-y-4">{children}</fieldset>
      {canManage && <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("save")}</button>}
    </form>
  );
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      {form("availability", (
        <>
          <label className="flex items-center gap-3 font-semibold"><input type="checkbox" name="open" defaultChecked={m.get("store_availability")?.open !== false} className="h-5 w-5 accent-plum" />{t("availability.open")}</label>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{text("store_availability", "message_en", 200, { dir: "ltr" })}{text("store_availability", "message_ar", 200, { dir: "rtl" })}</div>
        </>
      ))}
      {form("contact", (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {text("contact", "whatsapp_number", 20, { dir: "ltr", type: "tel" })}{text("contact", "phone", 20, { dir: "ltr", type: "tel" })}
          {text("contact", "email", 120, { dir: "ltr", type: "email" })}{text("contact", "instagram", 200, { dir: "ltr", type: "url" })}
          {text("contact", "facebook", 200, { dir: "ltr", type: "url" })}<span className="hidden md:block" />
          {text("contact", "address_en", 300, { dir: "ltr" })}{text("contact", "address_ar", 300, { dir: "rtl" })}
        </div>
      ))}
      {form("policies", (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {text("policies", "returns_en", 5000, { rows: 6, dir: "ltr" })}{text("policies", "returns_ar", 5000, { rows: 6, dir: "rtl" })}
          {text("policies", "privacy_en", 5000, { rows: 6, dir: "ltr" })}{text("policies", "privacy_ar", 5000, { rows: 6, dir: "rtl" })}
        </div>
      ))}
    </>
  );
}
