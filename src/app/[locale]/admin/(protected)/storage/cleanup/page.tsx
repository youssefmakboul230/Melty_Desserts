import { getTranslations, setRequestLocale } from "next-intl/server";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { fileKey, formatBytes } from "@/lib/storage";
import { requireStaffPage } from "@/server/auth";
import { getCleanupData, previewDatabaseCleanup } from "@/server/storage";
import { excludeFileAction, runDatabaseCleanupAction, runRetentionAction, saveRetentionRuleAction } from "@/server/storage-actions";

export const dynamic = "force-dynamic";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";
const input = "rounded-2xl border border-plum/20 bg-white px-4 py-2.5 text-base";
const ROWS = ["webhook_events", "notifications", "upload_failures", "carts"] as const;

export default async function CleanupPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "storage.view");
  const t = await getTranslations({ locale, namespace: "Admin.cleanup" });
  const ts = await getTranslations({ locale, namespace: "Admin.storage" });
  const canDb = permissions.includes("database.cleanup");
  const [data, counts] = await Promise.all([getCleanupData(), canDb ? previewDatabaseCleanup() : Promise.resolve(null)]);
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const when = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const due = data.candidates.filter((c) => c.enabled);
  const total = counts ? ROWS.reduce((s, k) => s + counts[k], 0) : 0;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
        <Link href="/admin/storage" className="rounded-full border-2 border-plum px-6 py-3 text-sm font-semibold">{t("back")}</Link>
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />

      <section className={card}>
        <h2 className="text-xl font-bold">{t("rules")}</h2>
        <p className="text-sm text-plum-500">{t("rulesHint")}</p>
        {data.rules.map((r) => (
          <form key={r.category} action={saveRetentionRuleAction} className="flex flex-wrap items-center gap-4 border-b border-plum/10 pb-3 text-sm">
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="category" value={r.category} />
            <span className="w-40 font-semibold">{ts(`category.${r.category}`)}</span>
            <label className="flex items-center gap-2"><input type="checkbox" name="enabled" value="1" defaultChecked={r.enabled} disabled={!permissions.includes("storage.configure")} className="size-4 accent-plum" />{t("enabled")}</label>
            <label className="flex items-center gap-2">{t("after")}<input type="number" name="days" min={7} max={3650} required defaultValue={r.retention_days} disabled={!permissions.includes("storage.configure")} className={`${input} w-28`} />{t("daysUnit")}</label>
            {permissions.includes("storage.configure") && <button className="rounded-full bg-plum px-5 py-2 font-semibold text-blush">{t("save")}</button>}
          </form>
        ))}
        <p className="text-xs text-plum-500">{t("protected")}</p>
        <p className="text-xs text-plum-500">{t("schedule")}</p>
      </section>

      <section className={card}>
        <h2 className="text-xl font-bold">{t("preview", { n: data.candidates.length })}</h2>
        {data.candidates.length === 0 ? <p className="text-sm text-plum-500">{t("nothingDue")}</p> : (
          <ul className="space-y-2 text-sm">
            {data.candidates.slice(0, 50).map((c) => (
              <li key={fileKey(c)} className="flex flex-wrap items-center justify-between gap-2 border-b border-plum/10 pb-2">
                <span>{ts(`category.${c.category}`)} {c.order_number && <span dir="ltr">{c.order_number}</span>} · <span dir="ltr">{formatBytes(Number(c.size_bytes))}</span> · {when(c.created_at)}{!c.enabled && <span className="ms-2 rounded-full bg-cream px-2 py-0.5 text-xs">{t("ruleOff")}</span>}</span>
                {permissions.includes("storage.configure") && (
                  <form action={excludeFileAction}>
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="file" value={fileKey(c)} /><input type="hidden" name="excluded" value="1" />
                    <button className="underline underline-offset-4">{ts("exclude")}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {permissions.includes("storage.cleanup") && (
          <form action={runRetentionAction}>
            <input type="hidden" name="locale" value={locale} />
            <ConfirmButton message={t("confirmRun", { n: due.length })} className="rounded-full bg-red-700 px-6 py-3 text-sm font-semibold text-white disabled:opacity-50">{t("run", { n: due.length })}</ConfirmButton>
          </form>
        )}
      </section>

      {counts && (
        <section className={card}>
          <h2 className="text-xl font-bold">{t("database")}</h2>
          <ul className="space-y-1 text-sm" data-testid="db-preview">{ROWS.map((k) => <li key={k} className="flex justify-between gap-3 rounded-2xl bg-cream px-4 py-2"><span>{t(`row.${k}`)}</span><span className="font-bold tabular-nums">{counts[k]}</span></li>)}</ul>
          <p className="rounded-2xl bg-green-50 px-4 py-3 text-sm">{t("kept")}</p>
          {total > 0 ? (
            <form action={runDatabaseCleanupAction} className="space-y-3 text-sm">
              <input type="hidden" name="locale" value={locale} />
              <a href={`/${locale}/admin/storage/cleanup/export`} className="inline-block rounded-full border-2 border-plum px-5 py-2 font-semibold">{t("backup")}</a>
              <label className="flex items-start gap-2"><input type="checkbox" name="understood" value="1" required className="mt-1 size-4 accent-plum" />{t("understood")}</label>
              <ConfirmButton message={t("confirmDb", { n: total })} className="rounded-full bg-red-700 px-6 py-3 font-semibold text-white">{t("runDb", { n: total })}</ConfirmButton>
            </form>
          ) : <p className="text-sm text-plum-500">{t("nothingDb")}</p>}
        </section>
      )}

      <section className={card}>
        <h2 className="text-xl font-bold">{t("history")}</h2>
        {data.runs.length === 0 ? <p className="text-sm text-plum-500">{t("noHistory")}</p> : (
          <ul className="space-y-1 text-sm">{data.runs.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 border-b border-plum/10 pb-1"><span>{t(`kind.${r.kind}`)} · {t(`trigger.${r.trigger_source}`)} · {t(`status.${r.status}`)}{r.error ? <span className="text-red-700" dir="ltr"> ({r.error})</span> : null}</span><span>{r.kind === "DATABASE" ? t("rowsN", { n: r.rows_affected ?? 0 }) : t("filesN", { n: r.files_deleted ?? 0, size: formatBytes(Number(r.bytes_freed ?? 0)) })} · {when(r.started_at)}</span></li>)}</ul>
        )}
        {data.deletions.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">{t("deletedFiles")}</summary>
            <ul className="mt-2 space-y-1 text-xs">{data.deletions.map((d) => <li key={`${d.path}-${d.deleted_at}`} className="flex flex-wrap justify-between gap-2 border-b border-plum/10 pb-1"><span className="break-all" dir="ltr">{d.path}</span><span>{t(`method.${d.method}`)} · <span dir="ltr">{formatBytes(Number(d.size_bytes ?? 0))}</span> · {when(d.deleted_at)}</span></li>)}</ul>
          </details>
        )}
      </section>
    </>
  );
}
