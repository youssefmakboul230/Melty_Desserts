import { LogoMark } from "./logo";

/**
 * Renders a product photo exactly as uploaded (no resizing/recompression). Without a photo, shows an on-brand placeholder.
 * Explicit aspect ratio prevents layout shift while large originals load.
 */
export function ProductImage({ url, alt, className = "", priority = false, placeholderLabel }: { url?: string | null; alt: string; className?: string; priority?: boolean; placeholderLabel: string }) {
  if (!url) {
    return (
      <div role="img" aria-label={placeholderLabel} className={`relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-blush to-blush-100 ${className}`}>
        <span aria-hidden="true" className="absolute -bottom-10 -end-10 h-40 w-40 rounded-full bg-white/40" />
        <LogoMark className="relative h-1/2 w-auto text-plum/25" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={alt} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} decoding="async" className={`bg-blush-100 object-cover ${className}`} />
  );
}
