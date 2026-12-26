"use client";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { forgetOrderKey, orderKey, sendWithRetry } from "@/lib/checkout/submit";
import { formatMoney } from "@/lib/store/money";
import { siteTrack } from "@/lib/tracking/analytics";
import { getConsent, metaTrack } from "@/lib/tracking/meta";
import { placeOrderAction, quoteAction, type Quote, type QuoteIssue } from "@/server/checkout";
import { loyaltyOfferAction, type LoyaltyOffer } from "@/server/loyalty-actions";
import type { DeliveryConfig } from "@/server/delivery";
import { useCart } from "./cart-provider";
import type { Point } from "./location-picker";
import { readOrderRefs, rememberOrder } from "./order-refs";

const LocationPicker = dynamic(() => import("./location-picker"), { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-3xl bg-blush/40 sm:h-80" /> });

export type CheckoutZone = { id: string; name: string; fee: number; freeFrom: number | null; minMinutes: number | null; maxMinutes: number | null };
type Method = "COD" | "INSTAPAY";

const field = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base outline-none transition focus:border-plum focus:ring-2 focus:ring-plum/20 aria-[invalid=true]:border-red-600";

export function CheckoutForm({ zones, config }: { zones: CheckoutZone[]; config: DeliveryConfig }) {
  const t = useTranslations("Store.checkout");
  const locale = useLocale() as "en" | "ar";
  const router = useRouter();
  const { items, ready, clear } = useCart();
  const distance = config.mode === "DISTANCE";
  const [zoneId, setZoneId] = useState("");
  const [pin, setPin] = useState<Point | null>(null);
  const [street, setStreet] = useState("");
  const [method, setMethod] = useState<Method>("COD");
  const [codeInput, setCodeInput] = useState("");
  const [code, setCode] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ kind: string; fields?: string[]; issues?: QuoteIssue[] } | null>(null);
  const [phone, setPhone] = useState("");
  const [offer, setOffer] = useState<LoyaltyOffer | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [offerTry, setOfferTry] = useState(0);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [quoteTry, setQuoteTry] = useState(0);
  const lastKey = useRef<{ sig: string; key: string } | null>(null);     // used when the browser blocks storage
  const reqId = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);

  const sig = JSON.stringify({ items, zoneId, code, locale, pin });
  useEffect(() => {
    if (!ready || items.length === 0) return;
    const id = ++reqId.current;
    const timer = setTimeout(async () => {
      setQuoteFailed(false);
      const r = await sendWithRetry(() => quoteAction({ items, zoneId: zoneId || null, code, lat: pin?.lat ?? null, lng: pin?.lng ?? null, locale }), { again: (x) => !x.ok, timeoutMs: 15_000 });
      if (id !== reqId.current) return;
      if (r?.ok) setQuote(r.quote); else setQuoteFailed(true);
    }, 200);
    return () => clearTimeout(timer);
  }, [sig, ready, items, zoneId, code, locale, pin, quoteTry]);

  // InitiateCheckout: once per visit to this page, using the database-priced quote (never a browser number).
  const initiated = useRef(false);
  useEffect(() => {
    if (!quote || initiated.current || quote.lines.length === 0) return;
    initiated.current = true;
    metaTrack("InitiateCheckout", { content_ids: quote.lines.map((l) => l.variantId), content_type: "product", num_items: quote.lines.reduce((n, l) => n + l.qty, 0), value: quote.total, currency: "EGP" });
  }, [quote]);

  // Loyalty points are offered only when this device holds an earlier order of the same phone number.
  const base = quote ? quote.subtotal - quote.discount : 0;
  useEffect(() => {
    const refs = readOrderRefs();
    if (!refs.length || phone.replace(/\D/g, "").length < 10) return;
    let live = true;
    void loyaltyOfferAction({ refs, phone, base }).then((o) => { if (live) setOffer(o); }).catch(() => undefined);
    return () => { live = false; };
  }, [phone, base, offerTry]);

  if (!ready) return <p className="py-20 text-center text-plum-300">…</p>;
  if (items.length === 0) {
    return (
      <div className="space-y-4 py-20 text-center">
        <p className="text-lg">{t("empty")}</p>
        <Link href="/shop" className="inline-block rounded-full bg-plum px-8 py-3 font-semibold text-blush">{t("shopNow")}</Link>
      </div>
    );
  }
  if (!distance && zones.length === 0) return <p className="rounded-3xl bg-white p-6 text-center">{t("noZones")}</p>;

  const fresh = quote;      // the last numbers stay visible while a new price loads
  const redeem = usePoints && offer && offer.points > 0 ? offer : null;
  const total = Math.max(0, (fresh?.total ?? 0) - (redeem?.discount ?? 0));
  const zone = zones.find((z) => z.id === zoneId);
  const codeIssue = fresh?.issues.find((i) => i.code === "CODE_INVALID" || i.code === "CODE_MIN_SUBTOTAL");
  const itemIssues = fresh?.issues.filter((i) => i.variant_id) ?? [];
  const nameOf = (id?: string) => fresh?.lines.find((l) => l.variantId === id)?.name ?? "";
  const bad = (f: string) => !!error?.fields?.includes(f);
  const geoIssue = fresh?.issues.find((i) => i.code === "OUT_OF_RANGE" || i.code === "DELIVERY_NOT_CONFIGURED");
  const km = fresh?.zone?.distanceKm ?? null;
  const labels = { searchPlaceholder: t("mapSearchPlaceholder"), search: t("mapSearch"), searching: t("mapSearching"), useMyLocation: t("useMyLocation"), hint: t("mapHint"), notFound: t("mapNotFound"), geoDenied: t("geoDenied"), geoBlocked: t("geoBlocked"), geoUnavailable: t("geoUnavailable"), geoTimeout: t("geoTimeout"), mapLabel: t("mapLabel") };

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    if (!distance && !zoneId) { setError({ kind: "invalid", fields: ["zoneId"] }); return; }
    if (distance && !pin) { setError({ kind: "location" }); return; }
    const details = [["building", fd.get("building")], ["floor", fd.get("floor")], ["apartment", fd.get("apartment")]]
      .filter(([, v]) => String(v ?? "").trim()).map(([k, v]) => `${t(k as "building")} ${String(v).trim()}`)
      .concat(String(fd.get("landmark") ?? "").trim() ? [String(fd.get("landmark")).trim()] : []).join("، ");
    setBusy(true); setError(null);
    const order = {
      name: fd.get("name"), phone: fd.get("phone"), whatsapp: fd.get("whatsapp") || undefined, zoneId: zoneId || undefined, lat: pin?.lat, lng: pin?.lng, addressLine: street,
      addressDetails: details || undefined, notes: fd.get("notes") || undefined, paymentMethod: method, code: code || undefined,
      items, locale, website: fd.get("website") ?? "",
      redeemPoints: redeem?.points, loyaltyRef: redeem?.ref,
    };
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch { /* blocked */ }
    const orderSig = JSON.stringify(order);
    const key = lastKey.current?.sig === orderSig ? lastKey.current.key : orderKey(order, store);
    lastKey.current = { sig: orderSig, key };
    const sent = await sendWithRetry(
      () => placeOrderAction({ ...order, idempotencyKey: key, tracking: { consent: getConsent() === "granted", sourceUrl: window.location.href } }),
      { again: (r) => !r.ok && r.error === "server" },
    );
    const res = sent ?? { ok: false as const, error: "network" as const, issues: undefined, fields: undefined };
    if (res.ok) {
      forgetOrderKey(store);
      rememberOrder({ number: res.orderNumber, token: res.token });       // kept even if the next page is slow to open
      // AddPaymentInfo only after the order with the chosen method was really accepted.
      metaTrack("AddPaymentInfo", { content_ids: items.map((i) => i.variantId), content_type: "product", value: total, currency: "EGP" });
      siteTrack("order_placed", { order: res.orderNumber });
      clear();
      router.push(`/order/${res.orderNumber}?t=${res.token}`);
      return;
    }
    setBusy(false);
    if (res.error === "loyalty") { setUsePoints(false); setOfferTry((n) => n + 1); }
    setError({ kind: res.issues?.some((i) => i.code === "LOCATION_REQUIRED") ? "location" : res.error, fields: res.fields, issues: res.issues });
    if (res.error === "invalid") formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="grid items-start gap-8 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-8">
        <section role="group" aria-labelledby="co-h1" className="space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
          <h2 id="co-h1" className="font-display text-xl font-bold">{t("contact")}</h2>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("name")}
            <input name="name" required minLength={2} maxLength={160} autoComplete="name" aria-invalid={bad("name")} className={field} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("phone")}
              <input name="phone" type="tel" inputMode="tel" required autoComplete="tel" dir="ltr" aria-invalid={bad("phone")} aria-describedby="phone-hint" onBlur={(e) => { setPhone(e.target.value); setOffer(null); setUsePoints(false); }} className={`${field} text-start`} />
              <span id="phone-hint" className="block text-xs font-normal text-plum-300">{bad("phone") ? t("errors.phone") : t("phoneHint")}</span>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("whatsapp")}
              <input name="whatsapp" type="tel" inputMode="tel" dir="ltr" aria-invalid={bad("whatsapp")} className={`${field} text-start`} />
            </label>
          </div>
        </section>

        <section role="group" aria-labelledby="co-h2" className="space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
          <h2 id="co-h2" className="font-display text-xl font-bold">{t("where")}</h2>
          <LocationPicker value={pin} onChange={setPin} onAddress={(a) => setStreet((cur) => cur.trim() ? cur : a)} labels={labels} lang={locale} />
          {!distance && <p className="text-sm text-plum-500">{t("locationOptional")}</p>}
          {!distance && (
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("zone")}
              <select value={zoneId} onChange={(e) => setZoneId(e.target.value)} required aria-invalid={bad("zoneId")} className={field}>
                <option value="">{t("zonePlaceholder")}</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name} · {formatMoney(z.fee, locale)}</option>)}
              </select>
              {zone?.minMinutes != null && zone.maxMinutes != null && <span className="block text-xs font-normal text-plum-300">{t("eta", { min: zone.minMinutes, max: zone.maxMinutes })}</span>}
            </label>
          )}
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("address")}
            <input value={street} onChange={(e) => setStreet(e.target.value)} required minLength={5} maxLength={300} autoComplete="street-address" aria-invalid={bad("addressLine")} className={field} />
          </label>
          <div className="grid grid-cols-3 gap-3">
            {(["building", "floor", "apartment"] as const).map((k) => (
              <label key={k} className="flex flex-col gap-1.5 text-sm font-medium">{t(k)}<input name={k} maxLength={40} className={field} /></label>
            ))}
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("landmark")}
            <input name="landmark" maxLength={150} className={field} />
          </label>
        </section>

        <section role="group" aria-labelledby="co-h3" className="space-y-3 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
          <h2 id="co-h3" className="font-display text-xl font-bold">{t("payment")}</h2>
          {(["COD", "INSTAPAY"] as const).map((m) => (
            <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 transition ${method === m ? "border-plum bg-blush/40" : "border-plum/15 hover:border-plum/40"}`}>
              <input type="radio" name="payment" value={m} checked={method === m} onChange={() => setMethod(m)} className="mt-1 h-5 w-5 accent-plum" />
              <span><span className="block font-semibold">{m === "COD" ? t("cod") : t("instapay")}</span><span className="block text-sm text-plum-500">{m === "COD" ? t("codHint") : t("instapayHint")}</span></span>
            </label>
          ))}
          <label className="flex flex-col gap-1.5 pt-3 text-sm font-medium">{t("notes")}
            <textarea name="notes" rows={3} maxLength={500} placeholder={t("notesPlaceholder")} className={field} />
          </label>
        </section>
        <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -start-[9999px] h-0 w-0 opacity-0" />
      </div>

      <aside className="space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5 lg:sticky lg:top-24" aria-live="polite">
        <h2 className="font-display text-xl font-bold">{t("summary")}</h2>
        <ul className="divide-y divide-plum/10 text-sm">
          {fresh?.lines.map((l) => (
            <li key={l.key} className="flex justify-between gap-3 py-2"><span>{l.name}{l.label ? <span className="text-plum-300"> · {l.label}</span> : null} <span className="text-plum-300">×{l.qty}</span>{l.choices ? <span className="block text-xs text-plum-500">{l.choices}</span> : null}</span><span className="tabular-nums">{formatMoney(l.total, locale)}</span></li>
          )) ?? <li className="py-2 text-plum-300">…</li>}
        </ul>
        <div className="flex gap-2">
          <input value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())} maxLength={32} placeholder={t("code")} aria-label={t("code")} dir="ltr" className={`${field} py-2 text-sm`} />
          <button type="button" onClick={() => setCode(codeInput.trim())} className="shrink-0 rounded-full border border-plum px-5 text-sm font-semibold transition hover:bg-plum hover:text-blush">{t("apply")}</button>
        </div>
        {code && codeIssue && <p role="alert" className="text-sm text-red-700">{codeIssue.code === "CODE_MIN_SUBTOTAL" ? t("codeMin", { amount: formatMoney(codeIssue.min_subtotal ?? 0, locale) }) : t("codeInvalid")}</p>}
        {code && fresh?.code && <p className="text-sm text-green-800">{t("codeApplied")}: {fresh.code}</p>}
        {offer && (
          <div className="space-y-1 rounded-2xl bg-blush/40 p-3 text-sm">
            <p>{t("points.balance", { points: offer.balance })}</p>
            {offer.points > 0 ? (
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={usePoints} onChange={(e) => setUsePoints(e.target.checked)} className="h-5 w-5 accent-plum" />
                {t("points.use", { points: offer.points, amount: formatMoney(offer.discount, locale) })}
              </label>
            ) : <p className="text-plum-500">{t("points.notYet")}</p>}
          </div>
        )}
        <dl className="space-y-2 border-t border-plum/10 pt-3 text-sm">
          <div className="flex justify-between"><dt>{t("subtotal")}</dt><dd className="tabular-nums">{formatMoney(fresh?.subtotal ?? 0, locale)}</dd></div>
          <div className="flex justify-between"><dt>{distance && km !== null ? t("distanceFee", { km }) : t("deliveryFee")}</dt><dd className="tabular-nums">{(distance ? !pin : !zoneId) ? <span className="text-plum-300">{distance ? t("pinFirst") : t("chooseZone")}</span> : geoIssue ? "—" : fresh?.deliveryFee === 0 ? t("free") : formatMoney(fresh?.deliveryFee ?? 0, locale)}</dd></div>
          {(distance ? config.freeFrom : zone?.freeFrom) != null && fresh?.deliveryFee !== 0 && <p className="text-xs text-plum-300">{t("freeFrom", { amount: formatMoney((distance ? config.freeFrom : zone?.freeFrom) ?? 0, locale) })}</p>}
          {(fresh?.discount ?? 0) > 0 && <div className="flex justify-between text-green-800"><dt>{t("discount")}</dt><dd className="tabular-nums">−{formatMoney(fresh!.discount, locale)}</dd></div>}
          {redeem && <div className="flex justify-between text-green-800"><dt>{t("points.line")}</dt><dd className="tabular-nums">−{formatMoney(redeem.discount, locale)}</dd></div>}
          <div className="flex justify-between border-t border-plum/10 pt-3 text-lg font-bold"><dt>{t("total")}</dt><dd className="tabular-nums">{formatMoney(total, locale)}</dd></div>
        </dl>
        {itemIssues.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-2xl bg-red-50 p-3 text-sm text-red-800">
            {itemIssues.map((i, n) => <li key={n}>{i.code === "INSUFFICIENT_STOCK" ? t("errors.stock", { count: i.available ?? 0, name: nameOf(i.variant_id) }) : t("errors.soldOut", { name: nameOf(i.variant_id) || "" })}</li>)}
            <li><Link href="/cart" className="underline">{t("backToCart")}</Link></li>
          </ul>
        )}
        {quoteFailed && (
          <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{t("errors.quote")} <button type="button" onClick={() => setQuoteTry((n) => n + 1)} className="font-semibold underline">{t("retry")}</button></p>
        )}
        {geoIssue && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{geoIssue.code === "OUT_OF_RANGE" ? t("errors.outOfRange", { distance: geoIssue.distance_km ?? 0, max: geoIssue.max_km ?? 0 }) : t("errors.notConfigured")}</p>}
        {error && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error.kind as "invalid"}`)}{bad("zoneId") ? ` ${t("errors.zone")}` : ""}</p>}
        <button disabled={busy || !fresh || itemIssues.length > 0 || !!geoIssue} className="w-full rounded-full bg-plum px-6 py-4 text-base font-semibold text-blush shadow-lg shadow-plum/25 transition hover:bg-plum-700 disabled:cursor-not-allowed disabled:opacity-60">
          {busy ? t("placing") : t("place")}
        </button>
        <p className="text-center text-xs text-plum-300">{t("terms")}</p>
      </aside>
    </form>
  );
}
