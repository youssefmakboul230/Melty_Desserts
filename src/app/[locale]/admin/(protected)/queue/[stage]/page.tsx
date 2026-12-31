import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Flash } from "@/components/admin/flash";
import { ItemDetails } from "@/components/admin/item-details";
import { StatusBadge } from "@/components/admin/status-badge";
import { Link } from "@/i18n/navigation";
import { canEditItems } from "@/lib/admin/order-edit";
import type { OrderStatus } from "@/lib/order-status";
import { formatMoney } from "@/lib/store/money";
import { staffDb } from "@/server/admin-data";
import { changeStatusAction } from "@/server/admin-actions";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

/** One board per stage. The button moves an order to the next stage in the normal flow. */
const STAGES = {
  new: { status: "CONFIRMED", next: "PREPARING" },
  preparing: { status: "PREPARING", next: "READY_FOR_DELIVERY" },
  ready: { status: "READY_FOR_DELIVERY", next: "OUT_FOR_DELIVERY" },
  delivery: { status: "OUT_FOR_DELIVERY", next: "DELIVERED" },
} as const satisfies Record<string, { status: OrderStatus; next: OrderStatus }>;
type Stage = keyof typeof STAGES;

export default async function QueuePage({ params, searchParams }: { params: Promise<{ locale: string; stage: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale, stage } = await params;
  const sp = await searchParams;
  if (!(stage in STAGES)) notFound();
  const cur = stage as Stage;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "orders.view");
  const t = await getTranslations({ locale, namespace: "Admin.queue" });
  const to = await getTranslations({ locale, namespace: "Admin.order" });
  const ts = await getTranslations({ locale, namespace: "Status" });
  const db = await staffDb();
  const counts = await Promise.all((Object.keys(STAGES) as Stage[]).map(async (k) => [k, (await db.from("orders").select("id", { count: "exact", head: true }).eq("status", STAGES[k].status)).count ?? 0] as const));
  const { data } = await db.from("orders").select("id, order_number, customer_name, phone, delivery_zone_name, address_line, payment_method, payment_status, total, created_at, order_items(id, product_name_en, product_name_ar, variant_label, quantity)").eq("status", STAGES[cur].status).order("created_at", { ascending: true }).limit(200);
  const rows = (data ?? []) as unknown as { id: string; order_number: string; customer_name: string; phone: string; delivery_zone_name: string; address_line: string; payment_method: string; payment_status: string; total: number; created_at: string; order_items: { id: string; product_name_en: string; product_name_ar: string | null; variant_label: string | null; quantity: number }[] }[];
  const canMove = permissions.includes("orders.update_status");
  const canEdit = permissions.includes("orders.adjust_price");
  const date = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const errText = sp.err ? (["forbidden", "invalid", "failed", "state"].includes(sp.err) ? to(`errors.${sp.err}`) : to("errors.failed")) : null;
  return (
    <>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-plum-500">{t("lead")}</p>
      <nav className="flex flex-wrap gap-2" aria-label={t("title")}>
        {counts.map(([k, n]) => (
          <Link prefetch={false} key={k} href={`/admin/queue/${k}`} aria-current={k === cur ? "page" : undefined} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${k === cur ? "bg-plum text-blush" : "bg-white hover:bg-blush/60"}`}>
            {t(`stages.${k}`)} <span className={`ms-1 rounded-full px-2 py-0.5 text-xs ${k === cur ? "bg-blush/20" : "bg-plum/10"}`}>{n}</span>
          </Link>
        ))}
      </nav>
      <Flash ok={sp.ok} err={sp.err} okText={sp.ok === "status" ? to("messages.status") : null} errText={errText} />
      {!canMove && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm">{t("noPermission")}</p>}
      {rows.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("empty")}</p> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-4">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link prefetch={false} href={`/admin/orders/${r.id}`} className="font-bold underline underline-offset-4" dir="ltr">{r.order_number}</Link>
                  <StatusBadge value={r.payment_method} kind="method" locale={locale} /><StatusBadge value={r.payment_status} kind="pay" locale={locale} />
                </div>
                <p className="text-sm">{r.customer_name} · <span dir="ltr">{r.phone}</span></p>
                <p className="text-sm text-plum-500">{r.delivery_zone_name}: {r.address_line}</p>
                <p className="text-xs text-plum-500">{t("wait", { date: date(r.created_at) })} · {t("items", { n: r.order_items.reduce((a, i) => a + i.quantity, 0) })}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-lg font-bold tabular-nums">{formatMoney(Number(r.total), locale)}</span>
                <Link prefetch={false} href={`/admin/orders/${r.id}`} className="rounded-full border border-plum/30 px-4 py-2 text-sm">{t("open")}</Link>
                {canEdit && canEditItems({ status: STAGES[cur].status, payment_method: r.payment_method }) && <Link prefetch={false} href={`/admin/orders/${r.id}/edit`} className="rounded-full border border-plum/30 px-4 py-2 text-sm">✎ {to("editItems")}</Link>}
                {canMove && (
                  <form action={changeStatusAction}>
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="locale" value={locale} /><input type="hidden" name="to" value={STAGES[cur].next} /><input type="hidden" name="back" value={cur} />
                    <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush transition hover:bg-plum-700">{t("moveTo", { status: ts(STAGES[cur].next) })}</button>
                  </form>
                )}
              </div>
              {(cur === "new" || cur === "preparing") && (
                <details className="w-full border-t border-plum/10 pt-3 text-sm">
                  <summary className="cursor-pointer font-semibold">{t("contents")}</summary>
                  <ul className="mt-2 space-y-3">
                    {r.order_items.map((i) => (
                      <li key={i.id}><b><span className="tabular-nums">{new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-GB").format(i.quantity)} ×</span> {(locale === "ar" ? i.product_name_ar : null) ?? i.product_name_en}</b><ItemDetails label={i.variant_label} qty={i.quantity} locale={locale} /></li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
