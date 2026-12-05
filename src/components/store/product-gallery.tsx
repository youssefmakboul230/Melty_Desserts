"use client";
import { useState } from "react";

type Img = { id: string; url: string; alt: string };

/** Image gallery. Shows the originals as uploaded; keyboard- and screen-reader accessible. */
export function ProductGallery({ images, name, placeholderLabel, logoSrc, labelThumb }: { images: Img[]; name: string; placeholderLabel: string; logoSrc: string; labelThumb: string }) {
  const [active, setActive] = useState(0);
  if (images.length === 0) {
    return (
      <div role="img" aria-label={placeholderLabel} className="relative flex aspect-square items-center justify-center overflow-hidden rounded-3xl bg-blush-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="" aria-hidden="true" className="h-3/4 w-3/4 object-contain opacity-30 mix-blend-multiply" />
        <span className="absolute inset-x-0 bottom-4 text-center text-sm font-medium text-plum-300">{placeholderLabel}</span>
      </div>
    );
  }
  const current = images[Math.min(active, images.length - 1)];
  return (
    <div className="space-y-3">
      <div className="aspect-square overflow-hidden rounded-3xl bg-blush-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.url} alt={current.alt || name} fetchPriority="high" decoding="async" className="h-full w-full object-cover" />
      </div>
      {images.length > 1 && (
        <ul className="grid grid-cols-5 gap-2" aria-label={labelThumb}>
          {images.map((img, i) => (
            <li key={img.id}>
              <button type="button" onClick={() => setActive(i)} aria-current={i === active} aria-label={`${labelThumb} ${i + 1}`}
                className={`aspect-square w-full overflow-hidden rounded-xl border-2 transition ${i === active ? "border-plum" : "border-transparent opacity-70 hover:opacity-100"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
