/** Small copy of a product photo (640 px wide WebP), stored next to the full one as `<name>-s.webp`. Cards, the cart and gallery thumbnails use it; the product page still shows the full photo. */
export const thumbPath = (p: string): string => p.replace(/\.(webp|png|jpe?g|avif)$/i, "-s.webp");
export const thumbUrl = (url: string): string => thumbPath(url);

/** The same photo straight from storage, in case our own /img address cannot answer. */
export const directUrl = (url: string): string | null =>
  url.startsWith("/img/") && process.env.NEXT_PUBLIC_SUPABASE_URL ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/product-images/${url.slice(5)}` : null;

/** When a photo fails to load: the full photo, then the full photo straight from storage, then stop. */
export function nextPhotoSource(full: string, tried: number, startedSmall: boolean): string | null {
  return [startedSmall ? full : null, directUrl(full)].filter((u): u is string => !!u)[tried] ?? null;
}

const advance = (img: HTMLImageElement, full: string, startedSmall: boolean) => {
  const tried = Number(img.dataset.fell ?? 0);
  const next = nextPhotoSource(full, tried, startedSmall);
  if (next) { img.dataset.fell = String(tried + 1); img.src = next; }
};

/** Spread on an <img>. The ref covers a photo that failed before the page's scripts were ready, when onError is not called. */
export const photoFallback = (full: string, startedSmall = true) => ({
  onError: (e: { currentTarget: HTMLImageElement }) => advance(e.currentTarget, full, startedSmall),
  ref: (img: HTMLImageElement | null) => { if (img?.complete && img.naturalWidth === 0 && img.currentSrc && !img.dataset.fell) advance(img, full, startedSmall); },
});
