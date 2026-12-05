"use client";
import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Link, usePathname } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";

export function MobileMenu({ links }: { links: { href: string; label: string }[] }) {
  const t = useTranslations("Store.nav");
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const open = openAt === pathname;                 // navigating to another page closes the menu
  const setOpen = (v: boolean) => setOpenAt(v ? pathname : null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenAt(null);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="mobile-menu" aria-label={t("menu")}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full transition hover:bg-plum/10 md:hidden">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      {open && mounted && createPortal(
        <div id="mobile-menu" role="dialog" aria-modal="true" aria-label={t("menu")} className="on-plum fixed inset-0 z-50 flex flex-col bg-plum text-blush md:hidden">
          <div className="flex items-center justify-between p-4">
            <LanguageSwitcher className="text-blush hover:bg-blush hover:text-plum" />
            <button type="button" onClick={() => setOpen(false)} aria-label={t("close")} className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-blush/10">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <nav className="flex flex-1 flex-col justify-center gap-2 px-8" aria-label={t("menu")}>
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="font-display text-4xl font-semibold py-2 transition hover:translate-x-2 rtl:hover:-translate-x-2">{l.label}</Link>
            ))}
          </nav>
        </div>,
        document.body,
      )}
    </>
  );
}
