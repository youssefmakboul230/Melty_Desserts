
/**
 * Hero composition: three arched frames (a classic boutique motif). Each frame shows a product photo when one is available,
 * otherwise a brand tone. Decorative; the arches are not interactive.
 */
type Arch = { x: number; y: number; w: number; h: number; fill: string; delay: string };
const ARCHES: Arch[] = [
  { x: 14, y: 190, w: 130, h: 310, fill: "#f7d9e3", delay: "0s" },
  { x: 160, y: 56, w: 160, h: 444, fill: "#4b1d3f", delay: "1.2s" },
  { x: 336, y: 250, w: 130, h: 250, fill: "#ecd3b6", delay: "2.4s" },
];
const archPath = ({ x, y, w, h }: Arch) => `M${x} ${y + h}V${y + w / 2}A${w / 2} ${w / 2} 0 0 1 ${x + w} ${y + w / 2}V${y + h}Z`;

export function HeroArt({ images = [], className = "" }: { images?: string[]; className?: string }) {
  return (
    <div className={`relative ${className}`} aria-hidden="true">
      <svg viewBox="0 0 480 540" className="w-full">
        <defs>{ARCHES.map((a, i) => <clipPath key={i} id={`arch-${i}`}><path d={archPath(a)} /></clipPath>)}</defs>
        <circle cx="240" cy="300" r="205" fill="#f7d9e3" opacity="0.55" />
        <path d={archPath({ ...ARCHES[1], x: 148, y: 44, w: 184, h: 456 })} fill="none" stroke="#b98a52" strokeWidth="1.5" />
        {ARCHES.map((a, i) => (
          <g key={i} className="motion-safe:animate-float" style={{ animationDelay: a.delay, transformOrigin: `${a.x + a.w / 2}px ${a.y + a.h}px` }}>
            <path d={archPath(a)} fill={a.fill} />
            {images[i] && <image href={images[i]} x={a.x} y={a.y} width={a.w} height={a.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#arch-${i})`} />}
          </g>
        ))}
        {!images[1] && (
          <g className="motion-safe:animate-float" style={{ animationDelay: ARCHES[1].delay, transformOrigin: "240px 500px" }}>
            <svg x="190" y="170" width="100" height="108" viewBox="236 70 590 640" fill="#f7d9e3"><path d="M298 465V252A115.5 115.5 0 0 1 529 252V465M529 252A115.5 115.5 0 0 1 760 252V405" fill="none" stroke="#f7d9e3" strokeWidth="106" strokeLinecap="round" strokeLinejoin="round" /><path d="M707 395C707 450 735 478 742 505C750 550 747 600 736 628C724 650 735 695 772 695C806 695 812 650 800 630C788 600 786 545 794 505C808 470 813 440 813 395Z" /></svg>
          </g>
        )}
        <path d="M0 500H480" stroke="#4b1d3f" strokeOpacity="0.15" />
        <path d="M424 120l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="#b98a52" />
        <circle cx="70" cy="110" r="5" fill="#b98a52" />
        <circle cx="452" cy="212" r="8" fill="#f0bdd0" />
      </svg>
    </div>
  );
}
