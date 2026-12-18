"use client";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { getConsent, setConsent, subscribeConsent } from "@/lib/tracking/meta";

/** Footer control: visit statistics and ad measurement are on by default; this switches them off (or back on). */
export function ConsentReset() {
  const t = useTranslations("Store.consent");
  const consent = useSyncExternalStore(subscribeConsent, getConsent, () => null);
  if (consent === null) return null;
  const on = consent === "granted";
  return <button type="button" onClick={() => setConsent(on ? "denied" : "granted")} className="underline-offset-4 hover:underline">{on ? t("turnOff") : t("turnOn")}</button>;
}
