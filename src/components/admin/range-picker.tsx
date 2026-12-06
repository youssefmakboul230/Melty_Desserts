import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { RANGE_KEYS, type Range } from "@/lib/admin/range";

/** Preset period buttons plus a custom from/to form. Works without JavaScript (plain links and a GET form). */
export async function RangePicker({ locale, base, range }: { locale: string; base: string; range: Range }) {
  const t = await getTranslations({ locale, namespace: "Admin.reports.range" });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <nav aria-label={t("label")} className="flex flex-wrap gap-1.5">
        {RANGE_KEYS.filter((k) => k !== "custom").map((k) => (
          <Link key={k} href={`${base}?range=${k}`} aria-current={range.key === k ? "page" : undefined} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${range.key === k ? "bg-plum text-blush" : "bg-white hover:bg-blush/60"}`}>{t(k)}</Link>
        ))}
      </nav>
      <form className="flex flex-wrap items-end gap-2" action={base}>
        <input type="hidden" name="range" value="custom" />
        <label className="flex flex-col gap-1 text-xs font-semibold">{t("from")}<input type="date" name="from" defaultValue={range.from} className="rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm font-normal" /></label>
        <label className="flex flex-col gap-1 text-xs font-semibold">{t("to")}<input type="date" name="to" defaultValue={range.to} className="rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm font-normal" /></label>
        <button className={`rounded-full border-2 px-5 py-2 text-sm font-semibold ${range.key === "custom" ? "border-plum bg-plum text-blush" : "border-plum"}`}>{t("apply")}</button>
      </form>
    </div>
  );
}
