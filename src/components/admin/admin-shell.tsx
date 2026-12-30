import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "@/components/store/language-switcher";
import { Link } from "@/i18n/navigation";
import type { Permission } from "@/lib/permissions";
import { signOutAction } from "@/server/auth-actions";
import { SectionBar } from "./section-bar";

/** Which section links each permission unlocks (the pages themselves enforce the permission again on the server). */
const LINKS: { href: string; any: Permission[] }[] = [
  { href: "/admin/erp", any: ["orders.view", "payments.view", "payments.verify"] }, { href: "/admin/orders/new", any: ["orders.create"] },
  { href: "/admin/queue/new", any: ["orders.view"] }, { href: "/admin/queue/preparing", any: ["orders.view"] },
  { href: "/admin/queue/ready", any: ["orders.view"] }, { href: "/admin/queue/delivery", any: ["orders.view"] },
  { href: "/admin/payments", any: ["payments.view", "payments.verify"] }, { href: "/admin/orders", any: ["orders.view"] }, { href: "/admin/receipts", any: ["orders.view"] },
  { href: "/admin/catalog", any: ["catalog.view"] }, { href: "/admin/catalog/new", any: ["catalog.manage"] },
  { href: "/admin/whatsapp", any: ["whatsapp.view"] }, { href: "/admin/whatsapp/templates", any: ["whatsapp.view", "notifications.manage"] },
  { href: "/admin/sales", any: ["finance.view", "reports.view"] }, { href: "/admin/profit", any: ["finance.view"] }, { href: "/admin/expenses", any: ["finance.view"] },
  { href: "/admin/offers", any: ["catalog.manage"] }, { href: "/admin/bundles", any: ["catalog.manage"] },
  { href: "/admin/catalog/categories", any: ["catalog.view"] }, { href: "/admin/catalog/options", any: ["catalog.view"] }, { href: "/admin/content", any: ["content.manage"] },
  { href: "/admin/settings/store", any: ["settings.view"] }, { href: "/admin/settings/staff", any: ["staff.manage"] }, { href: "/admin/settings/audit", any: ["audit.view"] },
  { href: "/admin/reports", any: ["reports.view"] }, { href: "/admin/loyalty", any: ["loyalty.view"] },
  { href: "/admin/analytics", any: ["analytics.view"] }, { href: "/admin/traffic", any: ["analytics.view"] }, { href: "/admin/storage", any: ["storage.view"] }, { href: "/admin/storage/cleanup", any: ["storage.view"] },
  { href: "/admin/settings/delivery", any: ["delivery.manage", "settings.view"] },
  { href: "/admin/settings/discounts", any: ["settings.view", "settings.manage"] },
  { href: "/admin/settings/instapay", any: ["settings.manage_sensitive"] },
];

export async function AdminShell({ locale, permissions, children }: { locale: string; permissions: Permission[]; children: React.ReactNode }) {
  const t = await getTranslations({ locale, namespace: "Admin" });
  const visible = LINKS.filter((l) => l.any.some((p) => permissions.includes(p))).map((l) => l.href);
  return (
    <div className="min-h-screen bg-cream text-plum">
      <header className="print:hidden border-b border-plum/10 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/admin" className="font-display text-lg font-bold">Melty Desserts</Link>
          <span className="flex-1" />
          <LanguageSwitcher />
          <form action={signOutAction}>
            <input type="hidden" name="locale" value={locale} />
            <button className="rounded-full border border-plum/30 px-4 py-1.5 text-sm transition hover:bg-plum hover:text-blush">{t("signOut")}</button>
          </form>
        </div>
      </header>
      <SectionBar visible={visible} />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">{children}</main>
    </div>
  );
}
