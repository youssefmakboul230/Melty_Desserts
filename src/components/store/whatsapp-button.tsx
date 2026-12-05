import { getTranslations } from "next-intl/server";
import { whatsappDigits } from "@/server/content";

/** Floating WhatsApp button. Rendered only when a valid business number is configured in settings. */
export async function WhatsAppButton({ locale, number }: { locale: string; number: string }) {
  const digits = whatsappDigits(number);
  if (!digits) return null;
  const t = await getTranslations({ locale, namespace: "Store.whatsapp" });
  return (
    <a href={`https://wa.me/${digits}?text=${encodeURIComponent(t("message"))}`} target="_blank" rel="noopener noreferrer" aria-label={t("label")}
      className="fixed bottom-5 end-5 z-40 inline-flex h-14 w-14 items-center justify-center rounded-full bg-plum text-blush shadow-lg shadow-plum/30 transition hover:scale-105 focus-visible:scale-105">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 20.5l1.6-5.4A8.5 8.5 0 1 1 21 11.5Z" /><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" strokeWidth="2.4" /></svg>
    </a>
  );
}
