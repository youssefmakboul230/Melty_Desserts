import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { listProducts } from "@/server/admin-catalog";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = { ACTIVE: "bg-green-100 text-green-900", INACTIVE: "bg-amber-100 text-amber-900", ARCHIVED: "bg-plum/10 text-plum-500" };

export default async function CatalogPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string; status?: string; ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "catalog.view");
  const t = await getTranslations({ locale, namespace: "Admin.catalog" });
  const rows = await listProducts(locale, sp.q ?? "", sp.status ?? "");
  const canManage = permissions.includes("catalog.manage");
  const money = (n: number) => formatMoney(n, locale as "en" | "ar");
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
        {canManage && <Link href="/admin/catalog/new" className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">+ {t("newProduct")}</Link>}
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} placeholder={t("search")} aria-label={t("search")} className="min-w-56 flex-1 rounded-full border border-plum/20 bg-white px-4 py-2.5 text-sm" />
        <select name="status" defaultValue={sp.status ?? ""} aria-label={t("status")} className="rounded-full border border-plum/20 bg-white px-4 py-2.5 text-sm">
          <option value="">{t("allStatuses")}</option>
          {["ACTIVE", "INACTIVE", "ARCHIVED"].map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}
        </select>
        <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("filter")}</button>
      </form>
      {rows.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("none")}</p> : (
        <ul className="space-y-3">
          {rows.map((p) => (
            <li key={p.id}>
              <Link href={`/admin/catalog/${p.id}`} className="flex flex-wrap items-center gap-4 rounded-2xl bg-white p-3 pe-5 transition hover:shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.image ? <img src={p.image} alt="" className="h-16 w-16 rounded-xl object-cover" /> : <span className="grid h-16 w-16 place-items-center rounded-xl bg-blush/50 text-xs text-plum-500">{t("noPhoto")}</span>}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{p.name}</p>
                  <p className="truncate text-xs text-plum-500" dir="ltr">{p.slug}{p.categories.length ? ` · ${p.categories.join(", ")}` : ""}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_STYLE[p.status] ?? ""}`}>{t(`statuses.${p.status}`)}</span>
                <div className="text-end text-sm">
                  <p className="font-semibold tabular-nums">{p.min === null ? "—" : p.min === p.max ? money(p.min) : `${money(p.min)} – ${money(p.max!)}`}</p>
                  <p className="text-xs text-plum-500">{t("sizesCount", { n: p.variants })}{p.stock !== null ? ` · ${t("stockCount", { n: p.stock })}` : ""}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
