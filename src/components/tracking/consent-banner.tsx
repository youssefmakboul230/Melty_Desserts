"use client";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import { getConsent, pixelEnabled, setConsent, subscribeConsent } from "@/lib/tracking/meta";

/** Shown only when something needs consent (today: the Meta Pixel). Declining is as easy as accepting. */
export function ConsentBanner() {
  const t = useTranslations("Store.consent");
  const consent = useSyncExternalStore(subscribeConsent, getConsent, () => "granted" as const);   // server render: hidden, no flash
  if (!pixelEnabled || consent) return null;
  return (
    <section aria-label={t("title")} className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-3xl bg-plum p-4 text-sm text-blush shadow-2xl sm:p-5">
      <p className="font-semibold">{t("title")}</p>
      <p className="mt-1 leading-relaxed text-blush/85">{t("body")} <Link href="/policies" className="underline underline-offset-4">{t("more")}</Link></p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setConsent("granted")} className="rounded-full bg-blush px-5 py-2 font-semibold text-plum">{t("accept")}</button>
        <button type="button" onClick={() => setConsent("denied")} className="rounded-full border border-blush/60 px-5 py-2 font-semibold">{t("decline")}</button>
      </div>
    </section>
  );
}

/** Footer control to change the choice later. */
export function ConsentReset() {
  const t = useTranslations("Store.consent");
  if (!pixelEnabled) return null;
  return <button type="button" onClick={() => setConsent(null)} className="underline-offset-4 hover:underline">{t("manage")}</button>;
}
