/**
 * Renders a product photo exactly as uploaded (no resizing/recompression). Without a photo, shows an on-brand placeholder.
 * Explicit aspect ratio prevents layout shift while large originals load.
 */
export function ProductImage({ url, alt, className = "", priority = false, placeholderLabel }: { url?: string | null; alt: string; className?: string; priority?: boolean; placeholderLabel: string }) {
  if (!url) {
    return (
      <div role="img" aria-label={placeholderLabel} className={`relative flex items-center justify-center overflow-hidden bg-blush-100 ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo.jpg" alt="" aria-hidden="true" className="h-3/4 w-3/4 object-contain opacity-30 mix-blend-multiply" loading="lazy" decoding="async" />
        <span className="absolute inset-x-0 bottom-3 text-center text-xs font-medium text-plum-300">{placeholderLabel}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={alt} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} decoding="async" className={`bg-blush-100 object-cover ${className}`} />
  );
}
