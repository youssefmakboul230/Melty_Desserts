"use client";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { Point } from "@/components/store/location-picker";
import { saveDeliveryPricingAction } from "@/server/admin-actions";

const LocationPicker = dynamic(() => import("@/components/store/location-picker"), { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-3xl bg-blush/40" /> });
const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm font-normal";

export type PricingValue = { mode: "ZONE" | "DISTANCE"; shop_lat: number | null; shop_lng: number | null; base_fee: number; per_km: number; min_fee: number; max_km: number | null; free_from: number | null };

export function DeliveryPricingForm({ value, canEdit }: { value: PricingValue; canEdit: boolean }) {
  const t = useTranslations("Admin.delivery.pricing");
  const tm = useTranslations("Store.checkout");
  const tc = useTranslations("Admin.common");
  const locale = useLocale();
  const [mode, setMode] = useState(value.mode);
  const [freeOn, setFreeOn] = useState(value.free_from !== null);
  const [shop, setShop] = useState<Point | null>(value.shop_lat !== null && value.shop_lng !== null ? { lat: value.shop_lat, lng: value.shop_lng } : null);
  const labels = { searchPlaceholder: tm("mapSearchPlaceholder"), search: tm("mapSearch"), searching: tm("mapSearching"), useMyLocation: tm("useMyLocation"), hint: t("mapHint"), notFound: tm("mapNotFound"), geoDenied: tm("geoDenied"), geoBlocked: tm("geoBlocked"), geoUnavailable: tm("geoUnavailable"), geoTimeout: tm("geoTimeout"), mapLabel: tm("mapLabel") };
  return (
    <form action={saveDeliveryPricingAction} className="space-y-5 rounded-2xl bg-white p-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="shop_lat" value={shop?.lat ?? ""} /><input type="hidden" name="shop_lng" value={shop?.lng ?? ""} />
      <h2 className="text-xl font-bold">{t("title")}</h2>
      <p className="text-sm text-plum-500">{t("lead")}</p>
      <fieldset disabled={!canEdit} className="space-y-3">
        {(["ZONE", "DISTANCE"] as const).map((m) => (
          <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${mode === m ? "border-plum bg-blush/40" : "border-plum/15"}`}>
            <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1 h-4 w-4 accent-plum" />
            <span><span className="block font-semibold">{t(m === "ZONE" ? "modeZone" : "modeDistance")}</span><span className="block text-sm text-plum-500">{t(m === "ZONE" ? "modeZoneHint" : "modeDistanceHint")}</span></span>
          </label>
        ))}
        {mode === "DISTANCE" && (
          <div className="space-y-4 pt-2">
            <div className="space-y-2"><h3 className="font-semibold">{t("shopLocation")}</h3><p className="text-sm text-plum-500">{shop ? t("shopSet", { lat: shop.lat.toFixed(5), lng: shop.lng.toFixed(5) }) : t("shopMissing")}</p>
              <LocationPicker value={shop} onChange={setShop} labels={labels} lang={locale} center={shop} /></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-sm font-semibold">{t("baseFee")}<input name="base_fee" type="number" step="0.01" min="0" defaultValue={value.base_fee} className={field} /></label>
              <label className="space-y-1 text-sm font-semibold">{t("perKm")}<input name="per_km" type="number" step="0.01" min="0" defaultValue={value.per_km} className={field} /></label>
              <label className="space-y-1 text-sm font-semibold">{t("minFee")}<input name="min_fee" type="number" step="0.01" min="0" defaultValue={value.min_fee} className={field} /></label>
              <label className="space-y-1 text-sm font-semibold">{t("maxKm")}<input name="max_km" type="number" step="0.1" min="0" defaultValue={value.max_km ?? ""} className={field} /></label>
            </div>
            <p className="text-xs text-plum-500">{t("formula")}</p>
          </div>
        )}
        <div className="space-y-2 rounded-xl border border-plum/15 p-3">
          <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={freeOn} onChange={(e) => setFreeOn(e.target.checked)} className="h-5 w-5 accent-plum" />{t("freeSwitch")}</label>
          <label className="block space-y-1 text-sm font-semibold">{t("freeFrom")}<input name="free_from" type="number" step="0.01" min="0.01" required={freeOn} disabled={!freeOn} defaultValue={value.free_from ?? ""} className={`${field} max-w-xs disabled:opacity-40`} /><span className="block text-xs font-normal text-plum-500">{freeOn ? t("freeFromHint") : t("freeOffHint")}</span></label>
        </div>
      </fieldset>
      {canEdit && <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush">{tc("save")}</button>}
    </form>
  );
}
