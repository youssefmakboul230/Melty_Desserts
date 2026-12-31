/** What is inside a box or mix, one entry per kind. n is null for mixes that are not counted by the piece. */
export type Choice = { n: number | null; name: string };

/** "A ×2، B ×1" (as the database writes it) -> one entry per kind. */
export function parseChoices(text: string): Choice[] {
  return text.split(/[,،]\s*/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(.*?)\s*×\s*(\d+)$/);
    return m ? { n: Number(m[2]), name: m[1] } : { n: null, name: s };
  });
}

/**
 * An order line keeps its size and the chosen pieces in one text: "Box of 12 · Dark – Almond ×2, Milk – Plain ×1".
 * This takes them apart. A plain size ("Medium · 8 pops") has no choices and stays whole.
 */
export function splitItemLabel(label: string | null | undefined): { size: string | null; choices: Choice[] } {
  if (!label) return { size: null, choices: [] };
  const at = label.lastIndexOf(" · ");
  const tail = at < 0 ? label : label.slice(at + 3);
  if (!/×\s*\d+\s*$/.test(tail) && !/[,،]/.test(tail)) return { size: label, choices: [] };
  return { size: at < 0 ? null : label.slice(0, at), choices: parseChoices(tail) };
}

/** Said above the list when several of the same box were ordered: the list is what goes in each one. */
export const eachText = (locale: string) => (locale === "ar" ? "في كل واحد:" : "In each one:");
