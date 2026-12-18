import { Link } from "@/i18n/navigation";

/** Small stroke icon set for the admin launcher (24x24, inherits the text colour). */
const PATHS = {
  erp: "M3 7l9-4 9 4-9 4-9-4zM3 12l9 4 9-4M3 17l9 4 9-4",
  catalog: "M4 6h16M4 12h16M4 18h10M18 16l3 3-3 3",
  inventory: "M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8",
  customers: "M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21a8 8 0 0116 0",
  delivery: "M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z",
  discount: "M20 12l-8 8-9-9V3h8l9 9zM7.5 7.5h.01",
  instapay: "M3 8h18v10H3zM3 12h18M7 16h3",
  sales: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  profit: "M12 2v20M17 6c0-1.700-2.200-3-5-3S7 4.300 7 6s2.200 3 5 3 5 1.300 5 3-2.200 3-5 3-5-1.300-5-3",
  expenses: "M3 6h18v12H3zM3 10h18M15 15h3",
  offers: "M12 2l2.900 6.300 6.800.7-5.100 4.600 1.500 6.700L12 17l-6.100 3.300 1.500-6.700L2.300 9l6.800-.7L12 2z",
  bundles: "M3 9l9-5 9 5-9 5-9-5zM3 9v7l9 5 9-5V9",
  whatsapp: "M21 12a9 9 0 01-13.400 7.800L3 21l1.300-4.400A9 9 0 1121 12zM9 9c0 3 3 6 6 6l1-2-2-1-1 1c-1-.5-2-1.500-2.500-2.500l1-1-1-2-1.500 1.500z",
  pay: "M12 8v4l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  new: "M12 5v14M5 12h14",
  prep: "M6 3h12l1 6H5l1-6zM5 9h14v10a2 2 0 01-2 2H7a2 2 0 01-2-2V9z",
  ready: "M5 13l4 4L19 7",
  truck: "M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z",
  done: "M12 22a10 10 0 100-20 10 10 0 000 20zM8 12l3 3 5-6",
  cancel: "M12 22a10 10 0 100-20 10 10 0 000 20zM9 9l6 6M15 9l-6 6",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  content: "M5 4h14v16H5zM9 8h6M9 12h6M9 16h3",
  reports: "M6 3h9l4 4v14H6zM14 3v5h5M9 17v-3M12 17v-6M15 17v-4",
  traffic: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z",
  analytics: "M4 20V4M4 20h16M8 16l3-5 3 3 5-7",
  storage: "M4 7c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3zM4 7v10c0 1.700 3.600 3 8 3s8-1.300 8-3V7M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3",
  loyalty: "M12 21s-8-4.5-8-11a4.5 4.5 0 018-2.8A4.5 4.5 0 0120 10c0 6.5-8 11-8 11z",
  settings: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.200l2-1.500-2-3.400-2.300.9a7 7 0 00-2-1.200L14 3h-4l-.6 2.600a7 7 0 00-2 1.200l-2.300-.9-2 3.400 2 1.500A7 7 0 005 12c0 .4 0 .8.1 1.200l-2 1.500 2 3.400 2.300-.9a7 7 0 002 1.200L10 21h4l.6-2.600a7 7 0 002-1.200l2.300.9 2-3.400-2-1.500c.1-.4.1-.8.1-1.200z",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "h-7 w-7" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** One big launcher button. `soon` renders a greyed, non-clickable tile for sections that arrive in a later milestone. */
export function Tile({ href, icon, title, desc, badge, soon, soonLabel }: { href?: string; icon: IconName; title: string; desc?: string; badge?: number | null; soon?: boolean; soonLabel?: string }) {
  const body = (
    <>
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-plum text-blush"><Icon name={icon} /></span>
      <span className="min-w-0 space-y-1">
        <span className="block text-lg font-bold leading-tight">{title}</span>
        {desc && <span className="block text-sm text-plum-500">{desc}</span>}
      </span>
      {badge ? <span className="absolute end-4 top-4 min-w-7 rounded-full bg-red-600 px-2 py-0.5 text-center text-xs font-bold text-white tabular-nums">{badge}</span> : null}
      {soon && <span className="absolute end-4 top-4 rounded-full bg-plum/10 px-3 py-0.5 text-xs font-semibold">{soonLabel}</span>}
    </>
  );
  const cls = "relative flex items-center gap-4 rounded-3xl bg-white p-5 shadow-sm shadow-plum/5 transition";
  if (soon || !href) return <div className={`${cls} opacity-60`} aria-disabled="true">{body}</div>;
  return <Link href={href} className={`${cls} hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-plum`}>{body}</Link>;
}
