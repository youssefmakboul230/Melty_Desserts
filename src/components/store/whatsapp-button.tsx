"use client";
import { useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { WhatsAppIcon } from "./whatsapp-icon";

/** Pages where the floating button would get in the way of paying: checkout (has its own CheckoutHelp links) and the order pages. */
const HIDDEN_ON = [/^\/checkout(\/|$)/, /^\/order(\/|$)/];

/**
 * Small floating WhatsApp button, fixed to the bottom corner at the end of the line: bottom-right in English, bottom-left in Arabic,
 * so it stays in view while scrolling. Opens the business WhatsApp chat directly. `digits` comes from the server settings.
 */
export function WhatsAppButton({ digits }: { digits: string }) {
  const t = useTranslations("Store.whatsapp");
  const pathname = usePathname();
  if (HIDDEN_ON.some((re) => re.test(pathname))) return null;
  return (
    <a href={`https://wa.me/${digits}?text=${encodeURIComponent(t("message"))}`} target="_blank" rel="noopener noreferrer" aria-label={t("label")}
      className="print:hidden fixed bottom-4 end-4 z-40 inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg shadow-black/25 ring-2 ring-white transition hover:scale-105 focus-visible:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum">
      <WhatsAppIcon className="h-9 w-9" />
    </a>
  );
}
