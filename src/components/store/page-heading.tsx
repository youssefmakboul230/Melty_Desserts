/** Page title block used by listing pages: gold eyebrow rule, large title, one-line lead. */
export function PageHeading({ title, lead }: { title: string; lead?: string }) {
  return (
    <header className="space-y-3 pt-10 sm:pt-14">
      <span aria-hidden="true" className="block h-0.5 w-12 rounded-full bg-gold" />
      <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">{title}</h1>
      {lead && <p className="max-w-2xl text-lg text-plum-500">{lead}</p>}
    </header>
  );
}
