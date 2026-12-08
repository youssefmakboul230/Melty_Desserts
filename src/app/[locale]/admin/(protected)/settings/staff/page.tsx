import { getTranslations, setRequestLocale } from "next-intl/server";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ErpFlash } from "@/components/admin/erp-flash";
import { requireStaffPage } from "@/server/auth";
import { addStaffAction, removeRoleAction, setStaffActiveAction } from "@/server/staff-actions";
import { getStaff } from "@/server/staff-data";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";

export default async function StaffPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { user } = await requireStaffPage(locale, "staff.manage");
  const t = await getTranslations({ locale, namespace: "Admin.staff" });
  const { roles, staff } = await getStaff();
  const ar = locale === "ar";
  const roleName = (r: { nameEn: string; nameAr: string }) => (ar ? r.nameAr : r.nameEn);
  const when = (iso: string) => new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <form action={addStaffAction} className={card}>
        <input type="hidden" name="locale" value={locale} />
        <h2 className="text-xl font-bold">{t("add")}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("email")}<input name="email" type="email" required maxLength={200} dir="ltr" autoComplete="off" className={`${input} text-start`} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("name")}<input name="name" maxLength={120} autoComplete="off" className={input} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("role")}
            <select name="role" required defaultValue="" className={input}><option value="" disabled>{t("choose")}</option>{roles.map((r) => <option key={r.id} value={r.id}>{roleName(r)}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("password")}<input name="password" type="password" minLength={12} maxLength={72} dir="ltr" autoComplete="new-password" className={`${input} text-start`} /><span className="text-xs font-normal text-plum-500">{t("passwordHint")}</span></label>
        </div>
        <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("add")}</button>
      </form>
      <ul className="space-y-3">
        {staff.map((m) => (
          <li key={m.id} className={card}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-bold">{m.name || m.email}{m.id === user.id && <span className="ms-2 rounded-full bg-blush px-2 py-0.5 text-xs">{t("you")}</span>}{!m.active && <span className="ms-2 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">{t("off")}</span>}</p>
                <p className="text-sm text-plum-500" dir="ltr">{m.email}</p>
                <p className="text-xs text-plum-500">{m.lastSignIn ? t("lastSignIn", { date: when(m.lastSignIn) }) : t("never")}</p>
              </div>
              {m.id !== user.id && (
                <form action={setStaffActiveAction}>
                  <input type="hidden" name="locale" value={locale} /><input type="hidden" name="user" value={m.id} /><input type="hidden" name="active" value={m.active ? "false" : "true"} />
                  <ConfirmButton message={m.active ? t("confirmOff") : t("confirmOn")} className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{m.active ? t("disable") : t("enable")}</ConfirmButton>
                </form>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {m.roles.map((r) => (
                <span key={r.id} className="inline-flex items-center gap-2 rounded-full bg-blush/60 py-1 pe-1 ps-4 text-sm font-semibold">
                  {roleName(r)}
                  {m.id !== user.id ? (
                    <form action={removeRoleAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="user" value={m.id} /><input type="hidden" name="role" value={r.id} />
                      <ConfirmButton message={t("confirmRemove")} className="rounded-full bg-white px-2 py-0.5 text-xs text-red-800">{t("remove")}</ConfirmButton>
                    </form>
                  ) : <span className="pe-3" />}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
