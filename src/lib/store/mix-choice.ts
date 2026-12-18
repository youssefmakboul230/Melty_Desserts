/** The 48 hidden "mix box" choices are named by slug: mix-<shape>-<chocolate>-<filling>. The picker uses this to group them into steps. */
export const MIX_SHAPES = ["hearts", "roses", "squares"] as const;
export const MIX_CHOCOLATES = ["milk", "dark", "white"] as const;
export type MixShape = (typeof MIX_SHAPES)[number];
export type MixChocolate = (typeof MIX_CHOCOLATES)[number];
export type MixChoice = { shape: MixShape; chocolate: MixChocolate; filling: string };

export function parseMixChoice(slug: string): MixChoice | null {
  const m = /^mix-(hearts|roses|squares)-(milk|dark|white)-([a-z]+(?:-[a-z]+)*)$/.exec(slug);
  return m ? { shape: m[1] as MixShape, chocolate: m[2] as MixChocolate, filling: m[3] } : null;
}
