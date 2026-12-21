import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/server/auth";
import { listConversations, queueStats } from "@/server/whatsapp-admin";
import { retryFailedAction, setAutomationAction } from "@/server/whatsapp-actions";
import { readAutomation } from "@/server/whatsapp/settings";
import { createAdminClient } from "@/server/supabase-admin";
import { waEnv } from "@/server/whatsapp/shared";

export const dynamic = "force-dynamic";

export default async function WhatsappInbox({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ show?: string; ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "whatsapp.view");
  const t = await getTranslations({ locale, namespace: "Admin.whatsapp" });
  const filter = sp.show === "needs" ? "needs" : "all";
  const [rows, stats, auto] = await Promise.all([listConversations(filter), queueStats(), readAutomation(createAdminClient())]);
  const env = waEnv(); const manage = permissions.includes("whatsapp.manage");
  const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso)) : "—");
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const chip = (on: boolean) => `rounded-full px-3 py-1 text-xs font-semibold ${on ? "bg-green-100 text-green-900" : "bg-amber-100 text-amber-900"}`;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
        {(manage || permissions.includes("notifications.manage")) && <Link href="/admin/whatsapp/templates" className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("templates")}</Link>}
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <section className="space-y-4 rounded-3xl bg-white p-6" aria-labelledby="h-switch">
        <div><h2 id="h-switch" className="text-lg font-bold">{t("switches.title")}</h2><p className="text-sm text-plum-500">{t("switches.lead")}</p></div>
        {([["replies", auto.replies], ["order_messages", auto.orderMessages]] as const).map(([which, on]) => (
          <div key={which} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 p-4 ${on ? "border-green-200" : "border-amber-300 bg-amber-50"}`}>
            <div className="space-y-1">
              <p className="font-semibold">{t(`switches.${which}.title`)} <span className={chip(on)}>{on ? t("switches.on") : t("switches.off")}</span></p>
              <p className="max-w-2xl text-sm text-plum-500">{t(`switches.${which}.${on ? "whenOn" : "whenOff"}`)}</p>
            </div>
            {manage && (
              <form action={setAutomationAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="which" value={which} /><input type="hidden" name="on" value={on ? "0" : "1"} />
                <button className={`rounded-full px-5 py-2 text-sm font-semibold ${on ? "border-2 border-plum" : "bg-plum text-blush"}`}>{on ? t("switches.turnOff") : t("switches.turnOn")}</button></form>
            )}
          </div>
        ))}
      </section>
      <section className="grid grid-cols-1 gap-4 rounded-3xl bg-white p-6 md:grid-cols-[minmax(0,1fr)_auto]" aria-labelledby="h-status">
        <div className="space-y-3">
          <h2 id="h-status" className="text-lg font-bold">{t("status.title")}</h2>
          <div className="flex flex-wrap gap-2">
            <span className={chip(!!env.config)}>{env.config ? t("status.sendOn") : t("status.sendOff")}</span>
            <span className={chip(!!env.appSecret && !!env.verifyToken)}>{env.appSecret && env.verifyToken ? t("status.receiveOn") : t("status.receiveOff")}</span>
            <span className={chip(!!env.cronSecret)}>{env.cronSecret ? t("status.cronOn") : t("status.cronOff")}</span>
          </div>
          {manage && <p className="text-xs text-plum-500">{t("status.webhookUrl")} <code dir="ltr" className="rounded bg-cream px-2 py-1">{site}/api/whatsapp/webhook</code></p>}
          <p className="text-sm text-plum-500">{t("status.queue", { pending: stats.pending, sent: stats.sent, failed: stats.failed })}</p>
        </div>
        {manage && stats.failed > 0 && <form action={retryFailedAction} className="self-start"><input type="hidden" name="locale" value={locale} /><button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush">{t("status.retry")}</button></form>}
      </section>
      {stats.recentFailed.length > 0 && (
        <section className="space-y-2 rounded-3xl bg-red-50 p-6 text-sm" aria-labelledby="h-failed">
          <h2 id="h-failed" className="text-lg font-bold text-red-900">{t("failed.title")}</h2>
          <ul className="space-y-1">{stats.recentFailed.map((n) => <li key={n.id}><span className="font-semibold" dir="ltr">{n.template_key}</span> · {when(n.created_at)} · <span className="text-red-900">{n.last_error ?? "—"}</span></li>)}</ul>
        </section>
      )}
      <nav aria-label={t("title")} className="flex gap-2 text-sm">
        {(["all", "needs"] as const).map((k) => <Link key={k} href={k === "all" ? "/admin/whatsapp" : "/admin/whatsapp?show=needs"} aria-current={filter === k ? "page" : undefined} className={`rounded-full px-4 py-1.5 font-semibold ${filter === k ? "bg-plum text-blush" : "border border-plum/25"}`}>{t(`filter.${k}`)}</Link>)}
      </nav>
      <section className="rounded-3xl bg-white p-2">
        {rows.length === 0 ? <p className="p-8 text-center text-plum-500">{t("none")}</p> : (
          <ul className="divide-y divide-plum/10">
            {rows.map((c) => (
              <li key={c.id}>
                <Link prefetch={false} href={`/admin/whatsapp/${c.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 transition hover:bg-blush/30">
                  <div className="min-w-0 space-y-1">
                    <p className="font-bold">{c.name ?? <span dir="ltr">+{c.waId}</span>} {c.name && <span className="text-sm font-normal text-plum-500" dir="ltr">+{c.waId}</span>}</p>
                    <p className="max-w-xl truncate text-sm text-plum-500">{c.previewDir === "OUT" ? `${t("you")}: ` : ""}{c.preview ?? "—"}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {c.needsHuman && <span className="rounded-full bg-red-100 px-3 py-1 font-semibold text-red-900">{t("needsHuman")}</span>}
                    {c.botPaused && <span className="rounded-full bg-plum/10 px-3 py-1 font-semibold">{t("botPaused")}</span>}
                    <span className="text-plum-500">{when(c.lastAt)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
