import { getTranslations, setRequestLocale } from "next-intl/server";
import { AutoSubmitForm } from "@/components/admin/auto-submit-form";
import { ErpFlash } from "@/components/admin/erp-flash";
import { ProductSwitch, SizeSwitches } from "@/components/admin/sale-switch";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { listCatalog, listCategoryOptions, listMenuOptions, type ProductRow } from "@/server/admin-catalog";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = { ACTIVE: "bg-green-100 text-green-900", INACTIVE: "bg-amber-100 text-amber-900", ARCHIVED: "bg-plum/10 text-plum-500" };
type SP = { q?: string; status?: string; category?: string; chocolate?: string; filling?: string; nut?: string; shape?: string; flag?: string; stock?: string; scope?: string; sort?: string; view?: string; ok?: string; err?: string };
const FILTER_KEYS = ["q", "status", "category", "chocolate", "filling", "nut", "shape", "flag", "stock", "scope", "sort", "view"] as const;

export default async function CatalogPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SP> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "catalog.view");
  const t = await getTranslations({ locale, namespace: "Admin.catalog" });
  const [all, categories, options] = await Promise.all([
    listCatalog(locale, { q: sp.q, status: sp.status, chocolate: sp.chocolate, filling: sp.filling, nut: sp.nut, shape: sp.shape, flag: sp.flag, stock: sp.stock, scope: sp.scope, sort: sp.sort }),
    listCategoryOptions(locale), listMenuOptions(),
  ]);
  const canManage = permissions.includes("catalog.manage");
  const switchLabels = { stop: t("switch.stop"), start: t("switch.start"), sizes: t("switch.sizes"), errors: { forbidden: t("switch.errors.forbidden"), nosize: t("switch.errors.nosize"), lastsize: t("switch.errors.lastsize"), failed: t("switch.errors.failed") } };
  const money = (n: number) => formatMoney(n, locale as "en" | "ar");
  const optName = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr || o.nameEn : o.nameEn);

  const rows = sp.category === "none" ? all.filter((r) => !r.categoryIds.length) : sp.category ? all.filter((r) => r.categoryIds.includes(sp.category!)) : all;
  const counts = new Map<string, number>(); let uncategorized = 0;
  for (const r of all) { if (!r.categoryIds.length) uncategorized++; for (const c of r.categoryIds) counts.set(c, (counts.get(c) ?? 0) + 1); }

  const href = (over: Partial<Record<(typeof FILTER_KEYS)[number], string>>) => {
    const u = new URLSearchParams();
    for (const k of FILTER_KEYS) { const v = k in over ? over[k] : sp[k]; if (v) u.set(k, v); }
    const qs = u.toString(); return `/admin/catalog${qs ? `?${qs}` : ""}`;
  };
  const active = FILTER_KEYS.filter((k) => k !== "sort" && k !== "view" && sp[k]).length;
  const grouped = sp.view !== "flat" && !sp.category && sp.scope !== "hidden";
  const sections: { key: string; title: string; items: ProductRow[] }[] = [];
  if (grouped) {
    for (const c of categories) { const items = rows.filter((r) => r.categoryIds[0] === c.id); if (items.length) sections.push({ key: c.id, title: c.name, items }); }
    const orphan = rows.filter((r) => !r.categoryIds.length || !categories.some((c) => c.id === r.categoryIds[0]));
    if (orphan.length) sections.push({ key: "none", title: t("uncategorized"), items: orphan });
  }

  const select = (name: string, label: string, value: string | undefined, opts: { v: string; l: string }[], allLabel: string) => (
    <select name={name} defaultValue={value ?? ""} aria-label={label} title={label} className="rounded-full border border-plum/20 bg-white px-3 py-2 text-sm">
      <option value="">{allLabel}</option>
      {opts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
  const ofKind = (kind: string) => options.filter((o) => o.kind === kind).map((o) => ({ v: o.id, l: optName(o) }));

  const card = (p: ProductRow) => (
    <li key={p.id} className="rounded-2xl bg-white transition hover:shadow-md">
      <div className="flex flex-wrap items-center justify-end gap-x-3 pe-4">
      <Link prefetch={false} href={`/admin/catalog/${p.id}`} className="flex min-w-60 flex-1 flex-wrap items-center gap-4 rounded-2xl p-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.image ? <img src={p.image} alt="" className="h-16 w-16 rounded-xl object-cover" /> : <span className="grid h-16 w-16 place-items-center rounded-xl bg-blush/50 text-xs text-plum-500">{t("noPhoto")}</span>}
        <div className="min-w-40 flex-1">
          <p className="truncate font-bold">{p.name}</p>
          <p className="truncate text-xs text-plum-500" dir="ltr">{p.slug}{p.categories.length ? ` · ${p.categories.join(", ")}` : ""}</p>
          <p className="mt-1 flex flex-wrap gap-1.5 text-[0.7rem] font-semibold">
            {p.featured && <span className="rounded-full bg-gold/20 px-2 py-0.5 text-plum">★ {t("flags.featured")}</span>}
            {p.bestSeller && <span className="rounded-full bg-blush px-2 py-0.5 text-plum">{t("flags.best")}</span>}
            {p.isNew && <span className="rounded-full bg-blush px-2 py-0.5 text-plum">{t("flags.new")}</span>}
            {p.hidden && <span className="rounded-full bg-plum/10 px-2 py-0.5 text-plum-500">{t("flags.hidden")}</span>}
            {p.stock !== null && p.stock <= 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-900">{t("flags.out")}</span>}
            {p.stock !== null && p.stock > 0 && p.lowStock && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{t("flags.low")}</span>}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_STYLE[p.status] ?? ""}`}>{t(`statuses.${p.status}`)}</span>
        <div className="text-end text-sm">
          <p className="font-semibold tabular-nums">{p.min === null ? "—" : p.min === p.max ? money(p.min) : `${money(p.min)} – ${money(p.max!)}`}</p>
          <p className="text-xs text-plum-500">{t("sizesCount", { n: p.variants })}{p.stock !== null ? ` · ${t("stockCount", { n: p.stock })}` : ""}</p>
        </div>
      </Link>
      {canManage && p.status !== "ARCHIVED" && <div className="py-3"><ProductSwitch id={p.id} name={p.name} active={p.status === "ACTIVE"} labels={switchLabels} /></div>}
      </div>
      {canManage && p.status !== "ARCHIVED" && p.sizes.length > 1 && <SizeSwitches sizes={p.sizes} name={p.name} labels={switchLabels} />}
    </li>
  );

  const chip = (label: string, n: number, over: string | undefined, on: boolean) => (
    <Link prefetch={false} key={label} href={href({ category: over })} aria-current={on} className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition ${on ? "border-plum bg-plum text-blush" : "border-plum/20 bg-white hover:border-plum"}`}>
      {label} <span className={on ? "text-blush/80" : "text-plum-500"}>{n}</span>
    </Link>
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
        {canManage && <Link href="/admin/catalog/new" className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">+ {t("newProduct")}</Link>}
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />

      <nav aria-label={t("category")} className="flex flex-wrap gap-2">
        {chip(t("allCategories"), all.length, undefined, !sp.category)}
        {categories.filter((c) => counts.get(c.id)).map((c) => chip(c.name, counts.get(c.id) ?? 0, c.id, sp.category === c.id))}
        {uncategorized > 0 && chip(t("uncategorized"), uncategorized, "none", sp.category === "none")}
      </nav>

      <AutoSubmitForm className="space-y-2 rounded-2xl bg-white/60 p-3" label={t("filter")}>
        {sp.category && <input type="hidden" name="category" value={sp.category} />}
        <div className="flex flex-wrap gap-2">
          <input name="q" defaultValue={sp.q ?? ""} placeholder={t("search")} aria-label={t("search")} className="min-w-56 flex-1 rounded-full border border-plum/20 bg-white px-4 py-2.5 text-sm" />
          {select("status", t("status"), sp.status, ["ACTIVE", "INACTIVE", "ARCHIVED"].map((s) => ({ v: s, l: t(`statuses.${s}`) })), t("allStatuses"))}
          {select("flag", t("flagLabel"), sp.flag, [{ v: "featured", l: t("flags.featured") }, { v: "best", l: t("flags.best") }, { v: "new", l: t("flags.new") }, { v: "nophoto", l: t("flags.nophoto") }], t("anyFlag"))}
          {select("stock", t("stockLabel"), sp.stock, [{ v: "low", l: t("flags.low") }, { v: "out", l: t("flags.out") }], t("anyStock"))}
          <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("filter")}</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {select("chocolate", t("chocolate"), sp.chocolate, ofKind("CHOCOLATE"), t("anyChocolate"))}
          {select("filling", t("filling"), sp.filling, ofKind("FILLING"), t("anyFilling"))}
          {select("nut", t("nut"), sp.nut, ofKind("NUT"), t("anyNut"))}
          {select("shape", t("shape"), sp.shape, ofKind("SHAPE"), t("anyShape"))}
          {select("scope", t("scopeLabel"), sp.scope, [{ v: "all", l: t("scope.all") }, { v: "hidden", l: t("scope.hidden") }], t("scope.regular"))}
          <span className="mx-1 hidden h-6 w-px bg-plum/15 sm:block" aria-hidden="true" />
          {select("sort", t("sortLabel"), sp.sort, [{ v: "new", l: t("sort.new") }, { v: "name", l: t("sort.name") }, { v: "price", l: t("sort.price") }, { v: "stock", l: t("sort.stock") }], t("sort.order"))}
          {select("view", t("viewLabel"), sp.view, [{ v: "flat", l: t("view.flat") }], t("view.grouped"))}
          {active > 0 && <Link href="/admin/catalog" className="rounded-full px-3 py-2 text-sm font-semibold text-plum-500 underline underline-offset-4">{t("reset")}</Link>}
        </div>
      </AutoSubmitForm>

      <p className="text-sm text-plum-500" role="status">{t("results", { n: rows.length })}</p>
      {rows.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("none")}</p> : grouped ? (
        <div className="space-y-5">
          {sections.map((g) => (
            <details key={g.key} open className="group">
              <summary className="mb-2 flex cursor-pointer list-none items-center gap-2 text-lg font-bold">
                <span aria-hidden="true" className="inline-block text-sm transition group-open:rotate-90 rtl:group-open:-rotate-90">▸</span>
                {g.title} <span className="rounded-full bg-plum/10 px-2.5 py-0.5 text-sm font-semibold text-plum-500">{g.items.length}</span>
              </summary>
              <ul className="space-y-3">{g.items.map(card)}</ul>
            </details>
          ))}
        </div>
      ) : (
        <ul className="space-y-3">{rows.map(card)}</ul>
      )}
    </>
  );
}
