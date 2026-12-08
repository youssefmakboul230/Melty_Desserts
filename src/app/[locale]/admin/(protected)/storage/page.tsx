import { getTranslations, setRequestLocale } from "next-intl/server";
import { BarChart } from "@/components/admin/charts";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { CATEGORIES, FILE_SORTS, fileKey, formatBytes, isReferenced, QUOTA, usageLevel } from "@/lib/storage";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { browseFiles, getStorageOverview } from "@/server/storage";
import { deleteFilesAction, excludeFileAction, saveThresholdsAction } from "@/server/storage-actions";

export const dynamic = "force-dynamic";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";
const input = "rounded-2xl border border-plum/20 bg-white px-4 py-2.5 text-base";
const PAGE = 24;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

type Search = { category?: string; q?: string; from?: string; to?: string; sort?: string; page?: string; ok?: string; err?: string };

export default async function StoragePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Search> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "storage.view");
  const t = await getTranslations({ locale, namespace: "Admin.storage" });
  const category = (CATEGORIES as readonly string[]).includes(sp.category ?? "") ? sp.category! : "";
  const sort = (FILE_SORTS as readonly string[]).includes(sp.sort ?? "") ? sp.sort! : "new";
  const search = (sp.q ?? "").trim().slice(0, 100);
  const from = sp.from && ISO.test(sp.from) ? sp.from : null;
  const to = sp.to && ISO.test(sp.to) ? sp.to : null;
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const [o, list] = await Promise.all([
    getStorageOverview(),
    browseFiles({ category, search, from, to, sort, offset: (page - 1) * PAGE, limit: PAGE }, permissions),
  ]);
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const day = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const used = o.usage.categories.reduce((s, c) => s + Number(c.bytes), 0);
  const files = o.usage.categories.reduce((s, c) => s + Number(c.files), 0);
  const gauges = [
    { key: "files", used, quota: QUOTA.storage },
    { key: "database", used: Number(o.usage.database_bytes), quota: QUOTA.database },
  ] as const;
  const canDelete = permissions.includes("storage.delete");
  const isOwner = canDelete && (await (await staffDb()).rpc("is_super_admin")).data === true;
  const canConfigure = permissions.includes("storage.configure");
  const pages = Math.max(1, Math.ceil(list.total / PAGE));
  const href = (extra: Record<string, string>) => `/admin/storage?${new URLSearchParams({ ...(category ? { category } : {}), ...(search ? { q: search } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), sort, ...extra })}`;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
        <Link href="/admin/storage/cleanup" className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("goCleanup")}</Link>
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {gauges.map((g) => {
          const level = usageLevel(g.used, g.quota, o.thresholds);
          const pct = (g.used / g.quota) * 100;
          return (
            <section key={g.key} className={card} data-testid={`gauge-${g.key}`}>
              <h2 className="text-lg font-bold">{t(`gauge.${g.key}`)}</h2>
              <p className="text-3xl font-bold tabular-nums" dir="ltr">{formatBytes(g.used)} / {formatBytes(g.quota)}</p>
              <div className="h-3 overflow-hidden rounded-full bg-plum/10" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={t(`gauge.${g.key}`)}>
                <div className={`h-full ${level === "critical" ? "bg-red-600" : level === "warn" ? "bg-amber-500" : "bg-plum"}`} style={{ width: `${Math.min(100, Math.max(1, pct))}%` }} />
              </div>
              <p className="text-sm text-plum-500">{t("remaining", { size: formatBytes(Math.max(0, g.quota - g.used)), pct: pct.toFixed(1) })}</p>
              {level !== "ok" && <p className={`rounded-2xl px-4 py-3 text-sm font-semibold ${level === "critical" ? "bg-red-50 text-red-800" : "bg-amber-50"}`}>{t(`warning.${level}`)}</p>}
            </section>
          );
        })}
      </div>
      <p className="text-xs text-plum-500">{t("quotaNote")}</p>

      <section className={card}>
        <h2 className="text-xl font-bold">{t("byCategory", { n: files })}</h2>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {CATEGORIES.map((c) => {
            const row = o.usage.categories.find((x) => x.category === c);
            return <li key={c}><Link href={`/admin/storage?category=${c}`} className="flex justify-between gap-3 rounded-2xl bg-cream px-4 py-3 text-sm hover:bg-blush/60"><span className="font-semibold">{t(`category.${c}`)}</span><span dir="ltr">{row?.files ?? 0} · {formatBytes(Number(row?.bytes ?? 0))}</span></Link></li>;
          })}
        </ul>
        <details>
          <summary className="cursor-pointer text-sm font-semibold">{t("tables")}</summary>
          <ul className="mt-2 space-y-1 text-sm">{o.usage.tables.map((x) => <li key={x.name} className="flex justify-between gap-3" dir="ltr"><span>{x.name}</span><span>≈{x.approx_rows} rows · {formatBytes(Number(x.bytes))}</span></li>)}</ul>
        </details>
        {o.snapshots.length > 1
          ? <BarChart label={t("trend")} data={o.snapshots.map((s) => ({ label: s.day.slice(5), value: Number(s.storage_bytes) }))} format={formatBytes} />
          : <p className="text-sm text-plum-500">{t("noTrend")}</p>}
      </section>

      {o.failures.length > 0 && (
        <section className={card}>
          <h2 className="text-xl font-bold">{t("failures")}</h2>
          <p className="text-sm text-plum-500">{t("failuresHint")}</p>
          <ul className="space-y-1 text-sm">{o.failures.map((x) => <li key={x.id} className="flex flex-wrap justify-between gap-2 border-b border-plum/10 pb-1"><span dir="ltr">{x.source} · {x.bucket} · {x.message}</span><span>{day(x.created_at)}</span></li>)}</ul>
        </section>
      )}

      <section className={card}>
        <h2 className="text-xl font-bold">{t("browse")}</h2>
        <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1 font-medium">{t("categoryLabel")}<select name="category" defaultValue={category} className={input}><option value="">{t("all")}</option>{CATEGORIES.map((c) => <option key={c} value={c}>{t(`category.${c}`)}</option>)}</select></label>
          <label className="flex flex-col gap-1 font-medium">{t("search")}<input name="q" defaultValue={search} className={input} placeholder="MD-10001" /></label>
          <label className="flex flex-col gap-1 font-medium">{t("from")}<input type="date" name="from" defaultValue={from ?? ""} className={input} /></label>
          <label className="flex flex-col gap-1 font-medium">{t("to")}<input type="date" name="to" defaultValue={to ?? ""} className={input} /></label>
          <label className="flex flex-col gap-1 font-medium">{t("sortLabel")}<select name="sort" defaultValue={sort} className={input}>{FILE_SORTS.map((s) => <option key={s} value={s}>{t(`sort.${s}`)}</option>)}</select></label>
          <button className="rounded-full border-2 border-plum px-6 py-2.5 font-semibold">{t("apply")}</button>
        </form>
        <p className="text-sm text-plum-500">{t("found", { n: list.total, size: formatBytes(Number(list.bytes)) })}</p>

        {canConfigure && list.files.map((x, i) => (
          <form key={fileKey(x)} id={`keep-${i}`} action={excludeFileAction} className="hidden">
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="file" value={fileKey(x)} />
            <input type="hidden" name="excluded" value={x.excluded ? "0" : "1"} /><input type="hidden" name="back" value="files" />
          </form>
        ))}
        <form action={deleteFilesAction} className="space-y-4">
          <input type="hidden" name="locale" value={locale} />
          {list.files.length === 0 ? <p className="text-sm text-plum-500">{t("empty")}</p> : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {list.files.map((x, i) => (
                <li key={fileKey(x)} data-testid="file-card" className="space-y-2 rounded-2xl border border-plum/15 p-3 text-xs">
                  {x.url
                    ? <a href={x.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link or the original product photo */}
                        <img src={x.url} alt="" loading="lazy" className="h-32 w-full rounded-xl bg-cream object-cover" />
                      </a>
                    : <div className="grid h-32 place-items-center rounded-xl bg-cream text-plum-500">{t("noPreview")}</div>}
                  <p className="font-semibold">{t(`category.${x.category}`)} · <span dir="ltr">{formatBytes(Number(x.size_bytes))}</span></p>
                  <p className="text-plum-500">{day(x.created_at)}</p>
                  <p className="break-all text-plum-500" dir="ltr">{x.path}</p>
                  {x.used_by && <p className={isReferenced(x) ? "font-semibold text-amber-700" : ""}>{t(`usedBy.${x.used_by}`)}{x.order_number ? <span dir="ltr"> {x.order_number}</span> : null}</p>}
                  {x.keep_reason && <p className="rounded-lg bg-red-50 px-2 py-1 font-semibold text-red-800">{t(`keep.${x.keep_reason}`)}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {canDelete && (!x.keep_reason || isOwner) && (x.category !== "payment_proof" || permissions.includes("payments.view"))
                      ? <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" name="file" value={fileKey(x)} className="size-4 accent-plum" />{t("select")}</label> : <span />}
                    {canConfigure && <button form={`keep-${i}`} className="underline underline-offset-4">{x.excluded ? t("unexclude") : t("exclude")}</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canDelete && list.files.length > 0 && (
            <div className="space-y-3 rounded-2xl bg-cream p-4 text-sm">
              <input name="reason" maxLength={300} placeholder={t("reason")} aria-label={t("reason")} className={`${input} w-full`} />
              <label className="flex items-start gap-2"><input type="checkbox" name="confirm_used" value="1" className="mt-1 size-4 accent-plum" />{t("confirmUsed")}</label>
              {isOwner && <label className="flex items-start gap-2 font-semibold text-red-800"><input type="checkbox" name="confirm_protected" value="1" className="mt-1 size-4 accent-red-700" />{t("confirmProtected")}</label>}
              <ConfirmButton message={t("confirmDelete")} className="rounded-full bg-red-700 px-6 py-3 font-semibold text-white">{t("deleteSelected")}</ConfirmButton>
              <p className="text-xs text-plum-500">{t("deleteNote")}</p>
            </div>
          )}
        </form>
        {pages > 1 && (
          <nav className="flex items-center justify-center gap-3 text-sm">
            {page > 1 && <Link href={href({ page: String(page - 1) })} className="rounded-full border border-plum/25 px-4 py-2">{t("prev")}</Link>}
            <span>{page} / {pages}</span>
            {page < pages && <Link href={href({ page: String(page + 1) })} className="rounded-full border border-plum/25 px-4 py-2">{t("next")}</Link>}
          </nav>
        )}
      </section>

      {canConfigure && (
        <details className={card}>
          <summary className="cursor-pointer text-lg font-bold">{t("thresholds")}</summary>
          <form action={saveThresholdsAction} className="flex flex-wrap items-end gap-3 text-sm">
            <input type="hidden" name="locale" value={locale} />
            <label className="flex flex-col gap-1 font-medium">{t("warnAt")}<input type="number" name="warn" min={1} max={99} required defaultValue={o.thresholds.warn_percent} className={input} /></label>
            <label className="flex flex-col gap-1 font-medium">{t("criticalAt")}<input type="number" name="critical" min={2} max={100} required defaultValue={o.thresholds.critical_percent} className={input} /></label>
            <button className="rounded-full bg-plum px-6 py-2.5 font-semibold text-blush">{t("save")}</button>
          </form>
        </details>
      )}
    </>
  );
}
