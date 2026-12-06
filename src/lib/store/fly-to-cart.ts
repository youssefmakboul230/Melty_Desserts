/**
 * "Add to cart" feedback: a small copy of the product photo flies along a curve to the cart icon in the header.
 * Purely visual: skipped for people who prefer reduced motion, and it never blocks or delays adding to the cart.
 */
export function flyToCart(fallback: Element | null) {
  if (typeof document === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = [...document.querySelectorAll<HTMLElement>("[data-cart-target]")].find((e) => e.getBoundingClientRect().width > 0);
  const photo = document.querySelector<HTMLElement>("[data-fly-source]");
  if (!target) return;
  let from = (photo ?? fallback)?.getBoundingClientRect();
  if (photo && from && (from.bottom < 0 || from.top > window.innerHeight)) from = fallback?.getBoundingClientRect() ?? from;   // photo scrolled away: start from the button
  if (!from) return;

  const size = Math.min(112, Math.max(56, from.width * 0.4));
  const to = target.getBoundingClientRect();
  const sx = from.left + from.width / 2 - size / 2;
  const sy = from.top + from.height / 2 - size / 2;
  const dx = to.left + to.width / 2 - size / 2 - sx;
  const dy = to.top + to.height / 2 - size / 2 - sy;

  const img = photo?.querySelector("img");
  const node = document.createElement(img ? "img" : "div");
  if (img instanceof HTMLImageElement && node instanceof HTMLImageElement) { node.src = img.currentSrc || img.src; node.alt = ""; }
  else node.style.background = "linear-gradient(135deg,#f7d9e3,#b98a52)";
  Object.assign(node.style, {
    position: "fixed", left: `${sx}px`, top: `${sy}px`, width: `${size}px`, height: `${size}px`, objectFit: "cover", borderRadius: "22px",
    zIndex: "9999", pointerEvents: "none", boxShadow: "0 14px 34px rgba(75,29,63,.35)", border: "3px solid #fff",
  });
  node.setAttribute("aria-hidden", "true");
  document.body.appendChild(node);
  const anim = node.animate([
    { transform: "translate(0,0) scale(1)", opacity: 1, offset: 0 },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.2 - 70}px) scale(.78)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${dx}px, ${dy}px) scale(.18)`, opacity: 0.35, offset: 1 },
  ], { duration: 800, easing: "cubic-bezier(.45,.05,.55,.95)", fill: "forwards" });
  const cleanup = () => node.remove();
  anim.onfinish = cleanup; anim.oncancel = cleanup;
  setTimeout(cleanup, 1500);
}
