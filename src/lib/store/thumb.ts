/** Small copy of a product photo (640 px wide WebP), stored next to the full one as `<name>-s.webp`. Cards, the cart and gallery thumbnails use it; the product page still shows the full photo. */
export const thumbPath = (p: string): string => p.replace(/\.(webp|png|jpe?g|avif)$/i, "-s.webp");
export const thumbUrl = (url: string): string => thumbPath(url);
/** If the small copy is missing, fall back to the full photo (once). */
export const fallbackToFull = (full: string) => (e: { currentTarget: HTMLImageElement }) => {
  const img = e.currentTarget;
  if (img.dataset.fell !== "1") { img.dataset.fell = "1"; img.src = full; }
};
