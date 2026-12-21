"use client";
import type { ReactNode } from "react";
import { Link, usePathname } from "@/i18n/navigation";

/** The logo link: goes to the home page, and on the home page itself scrolls back to the top (so the click is never a silent no-op). */
export function HomeLink({ label, children }: { label: string; children: ReactNode }) {
  const pathname = usePathname();
  return (
    <Link href="/" aria-label={label} className="shrink-0 text-plum" onClick={() => { if (pathname === "/") window.scrollTo({ top: 0, behavior: "smooth" }); }}>
      {children}
    </Link>
  );
}
