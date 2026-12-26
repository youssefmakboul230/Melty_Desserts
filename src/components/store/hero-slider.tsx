"use client";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import { photoFallback } from "@/lib/store/thumb";
import { LogoMark } from "./logo";

export type Slide = { id: string; slug: string; name: string; image: string | null; alt: string; price: string; badge: string | null };

const subscribeReduced = (cb: () => void) => { const m = window.matchMedia("(prefers-reduced-motion: reduce)"); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

/** Hero product slider: one product at a time, auto-advancing with a soft crossfade. Pauses on hover/focus, when the tab is hidden, and for reduced-motion users. */
export function HeroSlider({ slides, intervalMs }: { slides: Slide[]; intervalMs: number }) {
  const t = useTranslations("Store.slider");
  const [pos, setPos] = useState<{ index: number; seen: ReadonlySet<number> }>({ index: 0, seen: new Set([0]) });
  const index = pos.index, seen = pos.seen;
  const setIndex = useCallback((f: (i: number) => number) => setPos((p) => { const n = f(p.index); return n === p.index ? p : { index: n, seen: p.seen.has(n) ? p.seen : new Set(p.seen).add(n) }; }), []);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const count = slides.length;
  // Photos load on demand: the first, the next one (so the crossfade is instant) and any already seen — not all 8 on the first paint.
  const go = useCallback((i: number) => setIndex(() => ((i % count) + count) % count), [count, setIndex]);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    if (count < 2 || paused || hidden || reduced) return;
    const id = window.setTimeout(() => setIndex((i) => (i + 1) % count), intervalMs);
    return () => window.clearTimeout(id);
  }, [index, count, paused, hidden, reduced, intervalMs, setIndex]);

  return (
    <div
      role="region" aria-roledescription="carousel" aria-label={t("label")}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)} onBlurCapture={() => setPaused(false)}
      className="relative mx-auto w-full max-w-lg"
    >
      <div aria-hidden="true" className="absolute inset-x-6 top-8 bottom-16 rounded-full bg-blush/70 blur-2xl" />
      <div className="relative">
        {/* holds the height: a square photo plus room for the name and price under it */}
        <div aria-hidden="true" className="aspect-square" />
        <div aria-hidden="true" className="h-24" />
        {slides.map((s, i) => {
          const active = i === index;
          return (
            <Link
              prefetch={false} key={s.id} href={`/product/${s.slug}`} tabIndex={active ? 0 : -1} aria-hidden={!active}
              role="group" aria-roledescription="slide" aria-label={`${i + 1} / ${count}: ${s.name}`}
              className={`absolute inset-0 flex flex-col items-center transition-all duration-[900ms] ease-[cubic-bezier(0.22,0.7,0.2,1)] ${active ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-4 scale-[0.96] opacity-0"}`}
            >
              <span className="relative block aspect-square w-[94%] shrink-0 overflow-hidden rounded-[50%_50%_1.5rem_1.5rem/24%_24%_1.5rem_1.5rem] bg-gradient-to-b from-plum to-plum-700 shadow-2xl shadow-plum/25 ring-1 ring-gold/60 ring-offset-4 ring-offset-cream">
                {s.image && (seen.has(i) || i === (index + 1) % count || i === (index - 1 + count) % count) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.image} {...photoFallback(s.image, false)} alt={s.alt} loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : "auto"} decoding="async" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center"><LogoMark className="h-1/3 w-auto text-blush" /></span>
                )}
                {s.badge && <span className="absolute start-1/2 bottom-4 -translate-x-1/2 rounded-full bg-gold px-3 py-1 text-xs font-semibold text-white rtl:translate-x-1/2">{s.badge}</span>}
              </span>
              <span className="mt-5 block text-center">
                <span className="block font-display text-xl font-bold leading-snug">{s.name}</span>
                <span className="mt-0.5 block text-sm font-semibold text-plum-500">{s.price}</span>
              </span>
            </Link>
          );
        })}
      </div>
      {count > 1 && (
        <div className="relative mt-2 flex items-center justify-center gap-3" dir="ltr">
          <button type="button" onClick={() => go(index - 1)} aria-label={t("prev")} className="flex h-9 w-9 items-center justify-center rounded-full border border-plum/25 bg-white/70 transition hover:bg-plum hover:text-blush">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
          </button>
          <div className="flex items-center gap-2">
            {slides.map((s, i) => (
              <button key={s.id} type="button" onClick={() => go(i)} aria-label={t("goTo", { n: i + 1 })} aria-current={i === index}
                className={`h-2 rounded-full transition-all duration-500 ${i === index ? "w-7 bg-plum" : "w-2 bg-plum/25 hover:bg-plum/50"}`} />
            ))}
          </div>
          <button type="button" onClick={() => go(index + 1)} aria-label={t("next")} className="flex h-9 w-9 items-center justify-center rounded-full border border-plum/25 bg-white/70 transition hover:bg-plum hover:text-blush">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
          </button>
        </div>
      )}
    </div>
  );
}
