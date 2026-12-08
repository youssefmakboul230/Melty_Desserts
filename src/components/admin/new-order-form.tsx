"use client";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { BoxPicker, boxReady } from "@/components/store/box-picker";
import type { Point } from "@/components/store/location-picker";
import { useRouter } from "@/i18n/navigation";
import { addItem, lineKey, removeItem, setQty, type CartItem } from "@/lib/store/cart-core";
import { formatMoney } from "@/lib/store/money";
import { quoteAction, type Quote, type QuoteIssue } from "@/server/checkout";
import type { DeliveryConfig, ZoneView } from "@/server/delivery";
import { createStaffOrderAction } from "@/server/staff-order-actions";
import type { SellableVariant } from "@/server/staff-order-data";

const LocationPicker = dynamic(() => import("@/components/store/location-picker"), { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-3xl bg-blush/40" /> });
const card = "space-y-4 rounded-2xl bg-white p-5";
const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm font-normal aria-[invalid=true]:border-red-600";
const label = "flex flex-col gap-1 text-sm font-semibold";

export function NewOrderForm({ variants, zones, config }: { variants: SellableVariant[]; zones: ZoneView[]; config: DeliveryConfig }) {
  const t = useTranslations("Admin.newOrder");
  const c = useTranslations("Store.checkout");
  const o = useTranslations("Admin.order");
  const locale = useLocale() as "en" | "ar";
  const router = useRouter();
  const distance = config.mode === "DISTANCE";
  const [items, setItems] = useState<CartItem[]>([]);
  const [picks, setPicks] = useState<string[]>([]);
  const [pick, setPick] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [pin, setPin] = useState<Point | null>(null);
  const [street, setStreet] = useState("");
  const [code, setCode] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ kind: string; fields?: string[] } | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const reqId = useRef(0);

  const sig = JSON.stringify({ items, zoneId, code, pin, locale });
  useEffect(() => {
    const id = ++reqId.current;
    if (items.length === 0) return;
    const timer = setTimeout(async () => {
      const r = await quoteAction({ items, zoneId: zoneId || null, code, lat: pin?.lat ?? null, lng: pin?.lng ?? null, locale });
      if (id === reqId.current && r.ok) setQuote(r.quote);
    }, 300);
    return () => clearTimeout(timer);
  }, [sig, items, zoneId, code, pin, locale]);

  const shown = items.length ? quote : null;
  const nameOf = (id?: string) => variants.find((v) => v.id === id)?.name ?? "";
  const bad = (f: string) => !!error?.fields?.includes(f);
  const stockIssues = shown?.issues.filter((i) => i.variant_id) ?? [];
  const geoIssue = shown?.issues.find((i) => i.code === "OUT_OF_RANGE" || i.code === "DELIVERY_NOT_CONFIGURED");
  const codeIssue = shown?.issues.find((i) => i.code === "CODE_INVALID" || i.code === "CODE_MIN_SUBTOTAL");
  const issueText = (i: QuoteIssue) => i.code === "INSUFFICIENT_STOCK" ? c("errors.stock", { count: i.available ?? 0, name: nameOf(i.variant_id) }) : c("errors.soldOut", { name: nameOf(i.variant_id) });
  const labels = { searchPlaceholder: c("mapSearchPlaceholder"), search: c("mapSearch"), searching: c("mapSearching"), useMyLocation: c("useMyLocation"), hint: c("mapHint"), notFound: c("mapNotFound"), geoDenied: c("geoDenied"), geoBlocked: c("geoBlocked"), geoUnavailable: c("geoUnavailable"), geoTimeout: c("geoTimeout"), mapLabel: c("mapLabel") };

  const box = variants.find((v) => v.id === pick)?.box ?? null;
  const choicesOf = (i: CartItem) => {
    const options = variants.find((v) => v.id === i.variantId)?.box?.choices ?? [];
    const counts = new Map<string, number>();
    for (const id of i.picks ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
    return [...counts].map(([id, n]) => `${options.find((o) => o.id === id)?.name ?? ""}${variants.find((v) => v.id === i.variantId)?.box?.size ? ` ×${n}` : ""}`).join("، ");
  };

  function add() {
    if (!pick || (box && !boxReady(box.size, picks))) return;
    setItems((cur) => addItem(cur, pick, 1, 99, box ? picks : undefined));
    setPick(""); setPicks([]);
    setError(null);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (items.length === 0) { setError({ kind: "noItems" }); return; }
    if (!distance && !zoneId) { setError({ kind: "invalid", fields: ["zoneId"] }); return; }
    if (distance && !pin) { setError({ kind: "location" }); return; }
    const fd = new FormData(e.currentTarget);
    const text = (name: string) => String(fd.get(name) ?? "").trim() || undefined;
    setBusy(true); setError(null);
    try {
      const res = await createStaffOrderAction({
        source: text("source"), name: text("name") ?? "", phone: text("phone") ?? "", whatsapp: text("whatsapp"), locale: text("customerLocale"),
        zoneId: zoneId || undefined, lat: pin?.lat, lng: pin?.lng, addressLine: street, addressDetails: text("addressDetails"), notes: text("notes"),
        paymentMethod: text("paymentMethod"), code: code.trim() || undefined, items, idempotencyKey: key,
      });
      if (res.ok) { router.push(`/admin/orders/${res.id}`); return; }
      setError({ kind: res.error, fields: res.fields });
    } catch {
      setError({ kind: "server" });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} onChange={() => setError(null)} noValidate className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-6">
        <section className={card}>
          <h2 className="text-xl font-bold">{t("items")}</h2>
          <div className="flex gap-2">
            <select value={pick} onChange={(e) => { setPick(e.target.value); setPicks([]); }} aria-label={t("pick")} className={field}>
              <option value="">{t("pick")}</option>
              {variants.map((v) => <option key={v.id} value={v.id} disabled={v.stock < 1}>{v.name} ({t("stock", { n: v.stock })})</option>)}
            </select>
            <button type="button" onClick={add} disabled={!!box && !boxReady(box.size, picks)} className="shrink-0 disabled:opacity-40 rounded-full border border-plum px-5 text-sm font-semibold transition hover:bg-plum hover:text-blush">{t("add")}</button>
          </div>
          {box && <BoxPicker size={box.size} choices={box.choices} value={picks} onChange={setPicks} />}
          <ul className="divide-y divide-plum/10 text-sm">
            {items.map((i) => (
              <li key={lineKey(i)} className="flex flex-wrap items-center gap-3 py-2">
                <span className="min-w-0 flex-1">{nameOf(i.variantId)}{i.picks ? <span className="block text-xs text-plum-500">{choicesOf(i)}</span> : null}</span>
                <input type="number" min={1} max={99} value={i.qty} aria-label={`${t("qty")} ${nameOf(i.variantId)}`} className="w-20 rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm"
                  onChange={(e) => { const qty = Math.min(99, Math.max(1, Math.trunc(Number(e.target.value)) || 1)); setItems((cur) => setQty(cur, lineKey(i), qty)); }} />
                <button type="button" onClick={() => setItems((cur) => removeItem(cur, lineKey(i)))} className="text-red-700 underline">{t("remove")}</button>
              </li>
            ))}
          </ul>
        </section>

        <section className={card}>
          <h2 className="text-xl font-bold">{o("customer")}</h2>
          <label className={label}>{c("name")}<input name="name" maxLength={160} autoComplete="off" aria-invalid={bad("name")} className={field} /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>{c("phone")}<input name="phone" type="tel" dir="ltr" autoComplete="off" aria-invalid={bad("phone")} className={field} /></label>
            <label className={label}>{c("whatsapp")}<input name="whatsapp" type="tel" dir="ltr" autoComplete="off" aria-invalid={bad("whatsapp")} className={field} /></label>
            <label className={label}>{t("source")}<select name="source" className={field}><option value="ADMIN">{t("sourcePhone")}</option><option value="WHATSAPP">{t("sourceWhatsapp")}</option></select></label>
            <label className={label}>{t("customerLocale")}<select name="customerLocale" defaultValue="ar" className={field}><option value="ar">العربية</option><option value="en">English</option></select></label>
          </div>
        </section>

        <section className={card}>
          <h2 className="text-xl font-bold">{o("address")}</h2>
          {!distance && (
            <label className={label}>{c("zone")}
              <select value={zoneId} onChange={(e) => setZoneId(e.target.value)} aria-invalid={bad("zoneId")} className={field}>
                <option value="">{c("zonePlaceholder")}</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name} · {formatMoney(z.fee, locale)}</option>)}
              </select>
            </label>
          )}
          {distance && <LocationPicker value={pin} onChange={setPin} onAddress={(a) => setStreet((cur) => cur.trim() ? cur : a)} labels={labels} lang={locale} />}
          <label className={label}>{c("address")}<input value={street} onChange={(e) => setStreet(e.target.value)} maxLength={300} aria-invalid={bad("addressLine")} className={field} /></label>
          <label className={label}>{t("addressDetails")}<input name="addressDetails" maxLength={300} className={field} /></label>
          <label className={label}>{c("notes")}<textarea name="notes" rows={2} maxLength={500} className={field} /></label>
        </section>
      </div>

      <aside className={`${card} lg:sticky lg:top-6`} aria-live="polite">
        <h2 className="text-xl font-bold">{c("summary")}</h2>
        <label className={label}>{c("payment")}<select name="paymentMethod" className={field}><option value="COD">{c("cod")}</option><option value="INSTAPAY">{c("instapay")}</option></select></label>
        <label className={label}>{c("code")}<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={32} dir="ltr" className={field} /></label>
        {code.trim() && codeIssue && <p role="alert" className="text-sm text-red-700">{codeIssue.code === "CODE_MIN_SUBTOTAL" ? c("codeMin", { amount: formatMoney(codeIssue.min_subtotal ?? 0, locale) }) : c("codeInvalid")}</p>}
        <ul className="divide-y divide-plum/10 text-sm">
          {shown?.lines.map((l) => <li key={l.key} className="flex justify-between gap-3 py-1.5"><span>{l.name}{l.label ? ` · ${l.label}` : ""} ×{l.qty}{l.choices ? <span className="block text-xs text-plum-500">{l.choices}</span> : null}</span><span className="tabular-nums">{formatMoney(l.total, locale)}</span></li>)}
        </ul>
        {shown && (
          <dl className="space-y-1 border-t border-plum/10 pt-3 text-sm">
            <div className="flex justify-between"><dt>{c("subtotal")}</dt><dd>{formatMoney(shown.subtotal, locale)}</dd></div>
            <div className="flex justify-between"><dt>{c("deliveryFee")}</dt><dd>{(distance ? !pin : !zoneId) || geoIssue ? "—" : formatMoney(shown.deliveryFee, locale)}</dd></div>
            {shown.discount > 0 && <div className="flex justify-between text-green-800"><dt>{c("discount")}</dt><dd>−{formatMoney(shown.discount, locale)}</dd></div>}
            <div className="flex justify-between border-t border-plum/10 pt-2 text-lg font-bold"><dt>{c("total")}</dt><dd>{formatMoney(shown.total, locale)}</dd></div>
          </dl>
        )}
        {stockIssues.length > 0 && <ul role="alert" className="space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-800">{stockIssues.map((i, n) => <li key={n}>{issueText(i)}</li>)}</ul>}
        {geoIssue && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{geoIssue.code === "OUT_OF_RANGE" ? c("errors.outOfRange", { distance: geoIssue.distance_km ?? 0, max: geoIssue.max_km ?? 0 }) : c("errors.notConfigured")}</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error.kind as "invalid"}`)}{bad("phone") ? ` ${c("errors.phone")}` : ""}{bad("zoneId") ? ` ${c("errors.zone")}` : ""}</p>}
        <button disabled={busy || stockIssues.length > 0 || !!geoIssue} className="w-full rounded-full bg-plum px-5 py-3 text-sm font-semibold text-blush transition hover:bg-plum-700 disabled:opacity-60">{busy ? c("placing") : t("create")}</button>
        <p className="text-xs text-plum-500">{t("afterHint")}</p>
      </aside>
    </form>
  );
}
