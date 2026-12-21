import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { windowOpen } from "@/lib/whatsapp/retry";
import { requireStaffPage } from "@/server/auth";
import { createAdminClient } from "@/server/supabase-admin";
import { readAutomation } from "@/server/whatsapp/settings";
import { getThread } from "@/server/whatsapp-admin";
import { markHandledAction, replyAction, toggleBotAction } from "@/server/whatsapp-actions";

export const dynamic = "force-dynamic";
const clock = () => Date.now();

export default async function ThreadPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale, id } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "whatsapp.view");
  const t = await getTranslations({ locale, namespace: "Admin.whatsapp" });
  const th = await getThread(id);
  if (!th) notFound();
  const { conv, messages, orders } = th;
  const canReply = permissions.includes("whatsapp.reply");
  const auto = await readAutomation(createAdminClient());
  const open = windowOpen(conv.last_inbound_at as string | null, clock());
  const when = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const hidden = (<><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={conv.id as string} /></>);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1"><h1 className="text-3xl font-bold">{(conv.display_name as string | null) ?? `+${conv.wa_id}`}</h1><p className="text-sm text-plum-500" dir="ltr">+{conv.wa_id as string}</p></div>
        <Link href="/admin/whatsapp" className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("title")}</Link>
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="space-y-4 rounded-3xl bg-white p-6" aria-labelledby="h-thread">
          <h2 id="h-thread" className="sr-only">{t("thread")}</h2>
          <ul className="space-y-3" aria-live="polite">
            {messages.length === 0 && <li className="text-sm text-plum-500">{t("none")}</li>}
            {messages.map((m) => (
              <li key={m.id} className={`flex ${m.direction === "OUT" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] space-y-1 rounded-2xl px-4 py-2 text-sm ${m.direction === "OUT" ? "bg-plum text-blush" : "bg-cream"}`}>
                  {m.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.imageUrl} alt={t("image")} className="max-h-72 rounded-xl" />
                  )}
                  <p className="whitespace-pre-wrap">{m.body ?? (m.imageUrl ? "" : `[${m.type}]`)}</p>
                  <p className="text-[11px] opacity-70">{m.direction === "OUT" && (m.automated ? `${t("bot")} · ` : `${t("staff")} · `)}{when(m.at)}{m.direction === "OUT" && ` · ${t(`msgStatus.${m.status}`)}`}{m.error ? ` · ${m.error}` : ""}</p>
                </div>
              </li>
            ))}
          </ul>
          {canReply && (open ? (
            <form action={replyAction} className="space-y-2 border-t border-plum/10 pt-4">
              {hidden}
              <label className="flex flex-col gap-1.5 text-sm font-medium">{t("reply")}<textarea name="text" required rows={3} maxLength={1500} className="w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base" /></label>
              <p className="text-xs text-plum-500">{t("replyNote")}</p>
              <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("send")}</button>
            </form>
          ) : <p className="rounded-2xl bg-amber-50 p-4 text-sm">{t("windowClosed")}</p>)}
        </section>
        <aside className="space-y-6 lg:sticky lg:top-6">
          <section className="space-y-3 rounded-3xl bg-white p-6" aria-labelledby="h-bot">
            <h2 id="h-bot" className="text-lg font-bold">{t("assistant")}</h2>
            <p className="text-sm text-plum-500">{!auto.replies ? t("assistantOffAll") : conv.bot_paused ? t("assistantOff") : t("assistantOn")}</p>
            {canReply && (
              <form action={toggleBotAction}>{hidden}<input type="hidden" name="bot" value={conv.bot_paused ? "on" : "off"} />
                <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{conv.bot_paused ? t("resume") : t("pause")}</button></form>
            )}
            {canReply && conv.needs_human && <form action={markHandledAction}>{hidden}<button className="rounded-full border border-plum/30 px-5 py-2 text-sm font-semibold">{t("markHandled")}</button></form>}
            <p className="text-xs text-plum-500">{open ? t("windowOpen") : t("windowShut")}</p>
          </section>
          {orders.length > 0 && (
            <section className="space-y-2 rounded-3xl bg-white p-6" aria-labelledby="h-orders">
              <h2 id="h-orders" className="text-lg font-bold">{t("orders")}</h2>
              <ul className="space-y-1 text-sm">{orders.map((o) => <li key={o.id}><Link prefetch={false} href={`/admin/orders/${o.id}`} className="font-semibold underline underline-offset-4" dir="ltr">{o.order_number}</Link> <span className="text-plum-500">{o.status}</span></li>)}</ul>
              {conv.customer_id && permissions.includes("customers.view") && <Link prefetch={false} href={`/admin/customers/${conv.customer_id as string}`} className="inline-block text-sm font-semibold underline underline-offset-4">{t("customer")}</Link>}
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
