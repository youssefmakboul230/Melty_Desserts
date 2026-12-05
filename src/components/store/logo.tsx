/** Melty Desserts logo as vector (the "m" with a melting drip). Colours follow the text colour (currentColor). */
export function LogoMark({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="236 70 590 640" className={className} fill="currentColor">
      <path d="M298 465V252A115.5 115.5 0 0 1 529 252V465M529 252A115.5 115.5 0 0 1 760 252V405" fill="none" stroke="currentColor" strokeWidth="106" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M707 395C707 450 735 478 742 505C750 550 747 600 736 628C724 650 735 695 772 695C806 695 812 650 800 630C788 600 786 545 794 505C808 470 813 440 813 395Z" />
    </svg>
  );
}

/** Horizontal lockup for the header/footer: mark + "melty / DESSERTS". Always left-to-right, even on Arabic pages. */
export function Logo({ className = "", markClass = "h-10" }: { className?: string; markClass?: string }) {
  return (
    <span dir="ltr" className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark className={`${markClass} w-auto shrink-0`} />
      <span className="font-latin flex flex-col leading-none">
        <span className="text-[1.65rem] font-extrabold lowercase tracking-tight">melty</span>
        <span className="mt-1 text-[0.5rem] font-medium uppercase tracking-[0.55em]">Desserts</span>
      </span>
    </span>
  );
}
