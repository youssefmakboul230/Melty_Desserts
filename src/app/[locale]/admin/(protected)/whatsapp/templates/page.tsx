import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { placeholderOrder } from "@/lib/whatsapp/templates";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { saveTemplateAction } from "@/server/whatsapp-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";

export default async function TemplatesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale);
  if (!permissions.includes("whatsapp.view") && !permissions.includes("notifications.manage")) await requireStaffPage(locale, "whatsapp.view");
  const t = await getTranslations({ locale, namespace: "Admin.whatsapp" });
  const canEdit = permissions.includes("whatsapp.manage");
  const { data } = await (await staffDb()).from("message_templates").select("id, key, locale, body, wa_template_name, is_active").order("key").order("locale");
  const rows = (data ?? []) as { id: string; key: string; locale: string; body: string; wa_template_name: string | null; is_active: boolean }[];
  const keys = [...new Set(rows.map((r) => r.key))];
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-3xl font-bold">{t("templatesTitle")}</h1><p className="max-w-3xl text-plum-500">{t("templatesLead")}</p></div>
        <Link href="/admin/whatsapp" className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("title")}</Link>
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <p className="rounded-2xl bg-white p-4 text-sm">{t("placeholders")} <code dir="ltr">{"{name} {order_number} {total} {payment_method} {reason} {status}"}</code></p>
      {keys.map((k) => (
        <section key={k} className="space-y-4 rounded-3xl bg-white p-6" aria-labelledby={`h-${k}`}>
          <h2 id={`h-${k}`} className="text-lg font-bold" dir="ltr">{k}</h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {rows.filter((r) => r.key === k).map((r) => {
              const order = placeholderOrder(r.body);
              const meta = order.reduce((s, name, i) => s.replaceAll(`{${name}}`, `{{${i + 1}}}`), r.body);
              return (
                <form key={r.id} action={saveTemplateAction} className="space-y-3 rounded-2xl border border-plum/10 p-4" dir={r.locale === "ar" ? "rtl" : "ltr"}>
                  <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={r.id} />
                  <p className="text-sm font-bold">{r.locale === "ar" ? "العربية" : "English"}</p>
                  <fieldset disabled={!canEdit} className="space-y-3">
                    <textarea name="body" defaultValue={r.body} rows={4} maxLength={1000} required className={input} aria-label={`${k} ${r.locale}`} />
                    <label className="flex flex-col gap-1.5 text-sm font-medium">{t("waName")}<input name="wa_template_name" defaultValue={r.wa_template_name ?? ""} maxLength={120} pattern="[a-z0-9_]*" dir="ltr" className={input} placeholder="melty_order_ready_ar" /></label>
                    <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" name="is_active" defaultChecked={r.is_active} className="h-5 w-5 accent-plum" />{t("active")}</label>
                  </fieldset>
                  <details className="text-xs text-plum-500"><summary className="cursor-pointer font-semibold">{t("metaText")}</summary><p className="mt-2 whitespace-pre-wrap rounded-xl bg-cream p-3" dir={r.locale === "ar" ? "rtl" : "ltr"}>{meta}</p></details>
                  {canEdit && <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush">{t("save")}</button>}
                </form>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
