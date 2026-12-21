"use client";
import { type ReactNode, useRef } from "react";

/** A GET filter form that applies itself when a dropdown changes (the text box still uses Enter / the button). */
export function AutoSubmitForm({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} role="search" aria-label={label} className={className} onChange={(e) => { if ((e.target as HTMLElement).tagName === "SELECT") ref.current?.requestSubmit(); }}>
      {children}
    </form>
  );
}
