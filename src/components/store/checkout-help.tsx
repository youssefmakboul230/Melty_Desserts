import { useTranslations } from "next-intl";
import { WhatsAppIcon } from "./whatsapp-icon";

/** "Any question? Ask us on WhatsApp" link for the checkout page. Opens in a new tab, so what the customer typed stays in the form. */
export function CheckoutHelp({ digits }: { digits: string }) {
  const t = useTranslations("Store.checkout.help");
  return (
    <a href={`https://wa.me/${digits}?text=${encodeURIComponent(t("message"))}`} target="_blank" rel="noopener noreferrer"
      className="flex items-center gap-3 rounded-2xl border border-[#25D366] bg-[#25D366]/10 px-4 py-3 text-sm transition hover:bg-[#25D366]/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white"><WhatsAppIcon className="h-6 w-6" /></span>
      <span><span className="block font-semibold">{t("question")}</span><span className="block text-plum-500">{t("action")}</span></span>
    </a>
  );
}
