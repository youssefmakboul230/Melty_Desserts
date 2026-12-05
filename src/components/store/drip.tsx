/** Decorative "melting" motifs inspired by the logo's drip. Purely visual (aria-hidden). */
const DRIPS: [number, number, number][] = [[90, 14, 26], [210, 11, 14], [330, 16, 34], [470, 10, 12], [590, 14, 22], [730, 12, 40], [850, 16, 18], [980, 10, 28], [1090, 14, 16]];

function dripPath(base = 20, width = 1200) {
  let d = `M0 0 H${width} V${base}`;
  for (const [x, w, l] of [...DRIPS].sort((a, b) => b[0] - a[0])) {
    d += ` L${x + w * 1.6} ${base} C${x + w / 2} ${base} ${x + w / 2} ${base + l} ${x} ${base + l} C${x - w / 2} ${base + l} ${x - w / 2} ${base} ${x - w * 1.6} ${base}`;
  }
  return `${d} L0 ${base} Z`;
}

export function DripEdge({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1200 70" preserveAspectRatio="none" className={`block w-full ${className}`}>
      <path d={dripPath()} fill="currentColor" />
    </svg>
  );
}

export function FallingDrop({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 32" className={`motion-safe:animate-drip ${className}`}>
      <path d="M12 1C12 1 2 14 2 21a10 10 0 0 0 20 0C22 14 12 1 12 1Z" fill="currentColor" />
      <path d="M7.5 20.5a4.5 4.5 0 0 0 3 4.2" stroke="#F7D9E3" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}
