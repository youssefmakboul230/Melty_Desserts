import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { auditChanges } from "@/lib/admin/audit";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";
const input = "rounded-2xl border border-plum/20 bg-white px-3 py-2 text-sm";
const PAGE = 40;
const AREAS = ["orders", "payments", "payment_proofs", "payment_verification_logs", "products", "product_variants", "categories", "delivery_zones", "customers", "business_settings", "website_content", "user_roles", "role_permissions", "profiles", "message_templates", "inventory_movements", "loyalty_transactions", "storage_retention_rules", "storage_deletion_logs", "cleanup_runs"];

type Row = { id: number; created_at: string; actor_id: string | null; actor_role: string | null; action: string; entity_type: string; entity_id: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null };

export default async function AuditPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ area?: string; id?: string; before?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "audit.view");
  const t = await getTranslations({ locale, namespace: "Admin.audit" });
  const area = AREAS.includes(sp.area ?? "") ? sp.area! : "";
  const entity = (sp.id ?? "").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 64);
  const before = /^\d{1,15}$/.test(sp.before ?? "") ? Number(sp.before) : null;
  const db = await staffDb();
  let q = db.from("audit_logs").select("*").order("id", { ascending: false }).limit(PAGE + 1);
  if (area) q = q.eq("entity_type", area);
  if (entity) q = q.eq("entity_id", entity);
  if (before) q = q.lt("id", before);
  const { data } = await q;
  const all = (data ?? []) as Row[];
  const rows = all.slice(0, PAGE);
  const actors = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (actors.length) for (const p of ((await db.from("profiles").select("id, full_name").in("id", actors)).data ?? []) as { id: string; full_name: string | null }[]) if (p.full_name) names.set(p.id, p.full_name);
  const when = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const who = (r: Row) => (r.actor_id ? names.get(r.actor_id) ?? r.actor_id.slice(0, 8) : t("system"));
  const next = all.length > PAGE ? rows[rows.length - 1].id : null;
  const qs = (extra: Record<string, string>) => `/admin/settings/audit?${new URLSearchParams({ ...(area ? { area } : {}), ...(entity ? { id: entity } : {}), ...extra })}`;
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <form className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-semibold">{t("area")}<select name="area" defaultValue={area} className={input}><option value="">{t("all")}</option>{AREAS.map((a) => <option key={a} value={a}>{t(`areas.${a}`)}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-xs font-semibold">{t("record")}<input name="id" defaultValue={entity} dir="ltr" className={input} /></label>
        <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("show")}</button>
      </form>
      {rows.length === 0 ? <p className="text-plum-500">{t("empty")}</p> : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const changes = auditChanges(r.old_data, r.new_data);
            return (
              <li key={r.id} className="rounded-2xl bg-white p-4 text-sm shadow-sm shadow-plum/5">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                    <span><span className="font-bold">{AREAS.includes(r.entity_type) ? t(`areas.${r.entity_type}`) : r.entity_type}</span> · {t(`actions.${["INSERT", "UPDATE", "DELETE"].includes(r.action) ? r.action : "OTHER"}`)} · {who(r)}</span>
                    <span className="text-xs text-plum-500">{when(r.created_at)}</span>
                  </summary>
                  <p className="mt-2 text-xs text-plum-500" dir="ltr">{r.entity_id}</p>
                  <ul className="mt-2 space-y-1" dir="ltr">
                    {changes.map((c) => <li key={c.field} className="break-all"><span className="font-semibold">{c.field}</span>: {r.action === "UPDATE" && <><span className="text-plum-500 line-through">{c.from}</span> → </>}{r.action === "DELETE" ? c.from : c.to}</li>)}
                    {changes.length === 0 && <li className="text-plum-500">—</li>}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {next && <Link href={qs({ before: String(next) })} className="inline-block rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("older")}</Link>}
    </>
  );
}
