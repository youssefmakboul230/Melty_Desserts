"use client";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useCart } from "./cart-provider";

export function CartButton() {
  const t = useTranslations("Store.nav");
  const { count, ready, lastAdded } = useCart();
  const shown = ready ? count : 0;
  return (
    <Link href="/cart" data-cart-target aria-label={t("cartCount", { count: shown })} className="relative inline-flex h-11 w-11 items-center justify-center rounded-full transition hover:bg-plum/10">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 7h12l-1 12H7L6 7Z" /><path d="M9 7a3 3 0 0 1 6 0" />
      </svg>
      {shown > 0 && (
        <span key={lastAdded} className="absolute -end-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-plum px-1 text-[11px] font-bold tabular-nums text-blush motion-safe:animate-pop">{shown}</span>
      )}
    </Link>
  );
}
