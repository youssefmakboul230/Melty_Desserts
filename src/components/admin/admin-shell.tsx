import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "@/components/store/language-switcher";
import { Link } from "@/i18n/navigation";
import type { Permission } from "@/lib/permissions";
import { signOutAction } from "@/server/auth-actions";

const NAV: { href: string; key: string; any: Permission[] }[] = [
  { href: "/admin", key: "dashboard", any: [] },
  { href: "/admin/orders", key: "orders", any: ["orders.view"] },
  { href: "/admin/queue/new", key: "queue", any: ["orders.view"] },
  { href: "/admin/payments", key: "payments", any: ["payments.view", "payments.verify"] },
  { href: "/admin/settings/delivery", key: "delivery", any: ["delivery.manage", "settings.view"] },
  { href: "/admin/settings/discounts", key: "discounts", any: ["settings.view", "settings.manage"] },
  { href: "/admin/settings/instapay", key: "instapay", any: ["settings.manage_sensitive"] },
];

/** Staff navigation. Links are hidden when the person lacks the permission; the pages themselves enforce it again on the server. */
export async function AdminShell({ locale, permissions, children }: { locale: string; permissions: Permission[]; children: React.ReactNode }) {
  const t = await getTranslations({ locale, namespace: "Admin" });
  const items = NAV.filter((n) => n.any.length === 0 || n.any.some((p) => permissions.includes(p)));
  return (
    <div className="min-h-screen bg-cream text-plum">
      <header className="border-b border-plum/10 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <span className="font-display text-lg font-bold">Melty Desserts</span>
          <nav aria-label={t("nav.menu")} className="flex flex-1 flex-wrap gap-1 text-sm">
            {items.map((n) => <Link key={n.href} href={n.href} className="rounded-full px-3 py-1.5 font-medium transition hover:bg-blush/60">{t(`nav.${n.key}`)}</Link>)}
          </nav>
          <LanguageSwitcher />
          <form action={signOutAction}>
            <input type="hidden" name="locale" value={locale} />
            <button className="rounded-full border border-plum/30 px-4 py-1.5 text-sm transition hover:bg-plum hover:text-blush">{t("signOut")}</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">{children}</main>
    </div>
  );
}
