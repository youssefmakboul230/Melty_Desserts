"use client";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

type Item = { href: string; key: string; match?: string };
type Section = { key: string; home: string; prefixes: string[]; items: Item[] };

const SECTIONS: Section[] = [
  { key: "erp", home: "/admin/erp", prefixes: ["/admin/erp", "/admin/orders", "/admin/queue", "/admin/payments", "/admin/receipts"], items: [
    { href: "/admin/erp", key: "erp.overview" }, { href: "/admin/orders/new", key: "newOrder.title" }, { href: "/admin/queue/new", key: "queue.stages.new", match: "/admin/queue/new" },
    { href: "/admin/queue/preparing", key: "queue.stages.preparing" }, { href: "/admin/queue/ready", key: "queue.stages.ready" },
    { href: "/admin/queue/delivery", key: "queue.stages.delivery" }, { href: "/admin/payments", key: "nav.payments" }, { href: "/admin/orders", key: "nav.orders" }, { href: "/admin/receipts", key: "sheets.nav" },
  ] },
  { key: "catalog", home: "/admin/catalog", prefixes: ["/admin/catalog"], items: [{ href: "/admin/catalog", key: "catalog.title", match: "/admin/catalog" }, { href: "/admin/catalog/new", key: "catalog.newProduct" }, { href: "/admin/catalog/categories", key: "categories.title" }, { href: "/admin/catalog/options", key: "options.title" }] },
  { key: "finance", home: "/admin/sales", prefixes: ["/admin/sales", "/admin/profit", "/admin/expenses", "/admin/reports"], items: [
    { href: "/admin/sales", key: "reports.sales.title" }, { href: "/admin/profit", key: "reports.profit.title" }, { href: "/admin/expenses", key: "expenses.title" }, { href: "/admin/reports", key: "business.title" },
  ] },
  { key: "promo", home: "/admin/offers", prefixes: ["/admin/offers", "/admin/bundles"], items: [
    { href: "/admin/offers", key: "offers.title" }, { href: "/admin/bundles", key: "bundles.title" }, { href: "/admin/settings/discounts", key: "nav.discounts" },
  ] },
  { key: "whatsapp", home: "/admin/whatsapp", prefixes: ["/admin/whatsapp"], items: [{ href: "/admin/whatsapp", key: "whatsapp.inbox", match: "/admin/whatsapp" }, { href: "/admin/whatsapp/templates", key: "whatsapp.templates" }] },
  { key: "inventory", home: "/admin/inventory", prefixes: ["/admin/inventory"], items: [] },
  { key: "customers", home: "/admin/customers", prefixes: ["/admin/customers"], items: [] },
  { key: "loyalty", home: "/admin/loyalty", prefixes: ["/admin/loyalty"], items: [] },
  { key: "analytics", home: "/admin/analytics", prefixes: ["/admin/analytics"], items: [] },
  { key: "traffic", home: "/admin/traffic", prefixes: ["/admin/traffic"], items: [] },
  { key: "storage", home: "/admin/storage", prefixes: ["/admin/storage"], items: [{ href: "/admin/storage", key: "storage.title" }, { href: "/admin/storage/cleanup", key: "cleanup.title" }] },
  { key: "settings", home: "/admin/settings/delivery", prefixes: ["/admin/settings", "/admin/content"], items: [
    { href: "/admin/settings/store", key: "store.title" }, { href: "/admin/content", key: "content.title" }, { href: "/admin/settings/staff", key: "staff.title" }, { href: "/admin/settings/audit", key: "audit.title" },
    { href: "/admin/settings/delivery", key: "nav.delivery" }, { href: "/admin/settings/discounts", key: "nav.discounts" }, { href: "/admin/settings/instapay", key: "nav.instapay" },
  ] },
];

/** Shows where you are inside the admin: a way back to the launcher plus the section's own links. */
export function SectionBar({ visible }: { visible: string[] }) {
  const t = useTranslations("Admin");
  const path = usePathname();
  const sec = SECTIONS.find((s) => s.prefixes.some((p) => path === p || path.startsWith(`${p}/`)));
  if (!sec) return null;
  const items = sec.items.filter((i) => visible.includes(i.href));
  return (
    <div className="border-b border-plum/10 bg-white/70 print:hidden">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm">
        <Link href="/admin" className="rounded-full border border-plum/25 px-3 py-1 font-semibold transition hover:bg-plum hover:text-blush">← {t("home.back")}</Link>
        <span className="font-bold">{t(`sections.${sec.key}`)}</span>
        {items.length > 1 && (
          <nav aria-label={t(`sections.${sec.key}`)} className="flex flex-wrap gap-1">
            {items.map((i) => {
              const active = i.match ? path === i.match : path === i.href;
              return <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={`rounded-full px-3 py-1 font-medium transition ${active ? "bg-plum text-blush" : "hover:bg-blush/60"}`}>{t(i.key as "nav.orders")}</Link>;
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
