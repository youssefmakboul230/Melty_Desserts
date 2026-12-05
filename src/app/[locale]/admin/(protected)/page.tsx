import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPermissions, getUser } from "@/server/auth";
import { signOutAction } from "@/server/auth-actions";

export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Admin");
  const [user, permissions] = await Promise.all([getUser(), getPermissions()]);
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">{t("dashboard")}</h1>
        <form action={signOutAction}>
          <input type="hidden" name="locale" value={locale} />
          <button className="rounded-full border border-plum px-4 py-2 text-sm">{t("signOut")}</button>
        </form>
      </header>
      <p>{t("signedInAs", { email: user?.email ?? "" })}</p>
      <section className="rounded-2xl bg-blush-50 p-5">
        <h2 className="mb-2 font-semibold">{t("yourPermissions")}</h2>
        <ul className="flex flex-wrap gap-2 text-xs">
          {permissions.map((p) => <li key={p} className="rounded-full bg-plum/10 px-3 py-1">{p}</li>)}
        </ul>
      </section>
      <p className="text-sm text-plum-300">{t("placeholder")}</p>
    </main>
  );
}
