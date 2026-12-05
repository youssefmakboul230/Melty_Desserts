import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getPermissions, getUser } from "@/server/auth";
import { staffDb } from "@/server/admin-data";

export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Admin");
  const ts = await getTranslations("Status");
  const [user, permissions] = await Promise.all([getUser(), getPermissions()]);
  const db = await staffDb();
  const can = (p: string) => (permissions as string[]).includes(p);
  const count = async (status: string) => can("orders.view") ? (await db.from("orders").select("id", { count: "exact", head: true }).eq("status", status)).count ?? 0 : null;
  const [verify, confirmed] = await Promise.all([count("AWAITING_PAYMENT_VERIFICATION"), count("CONFIRMED")]);
  return (
    <>
      <h1 className="text-3xl font-bold">{t("dashboard")}</h1>
      <p className="text-plum-500">{t("signedInAs", { email: user?.email ?? "" })}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {verify !== null && <Link href="/admin/payments" className="rounded-2xl bg-white p-6 shadow-sm transition hover:shadow-md"><p className="text-4xl font-bold tabular-nums">{verify}</p><p className="mt-1 text-plum-500">{t("nav.payments")}</p></Link>}
        {confirmed !== null && <Link href="/admin/orders?status=CONFIRMED" className="rounded-2xl bg-white p-6 shadow-sm transition hover:shadow-md"><p className="text-4xl font-bold tabular-nums">{confirmed}</p><p className="mt-1 text-plum-500">{t("orders.title")} · {ts("CONFIRMED")}</p></Link>}
      </div>
      <section className="rounded-2xl bg-white p-5">
        <h2 className="mb-2 font-semibold">{t("yourPermissions")}</h2>
        <ul className="flex flex-wrap gap-2 text-xs">{permissions.map((p) => <li key={p} className="rounded-full bg-plum/10 px-3 py-1">{p}</li>)}</ul>
      </section>
    </>
  );
}
