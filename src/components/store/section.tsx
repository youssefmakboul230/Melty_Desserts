import { Link } from "@/i18n/navigation";
import { Reveal } from "./reveal";

export function Section({ title, href, viewAll, children, tone = "blush", id }: { title: string; href?: string; viewAll?: string; children: React.ReactNode; tone?: "blush" | "plum"; id?: string }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={tone === "plum" ? "on-plum bg-plum py-16 text-blush" : "py-12 sm:py-16"}>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-8 flex items-end justify-between gap-4">
          <h2 id={id ? `${id}-title` : undefined} className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
          {href && viewAll && <Link href={href} className="shrink-0 text-sm font-medium underline underline-offset-4 hover:opacity-70">{viewAll} <span aria-hidden="true" className="inline-block rtl:rotate-180">→</span></Link>}
        </Reveal>
        {children}
      </div>
    </section>
  );
}
