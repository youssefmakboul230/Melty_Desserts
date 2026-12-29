import type { ZoneView } from "@/server/delivery";

export type AreaGroup = { key: "CAIRO" | "GIZA" | "OTHER"; zones: ZoneView[] };

/** Delivery areas by governorate, each list in alphabetical order so a customer can find an area quickly. Empty groups are left out. */
export function groupAreas(zones: ZoneView[], locale: "en" | "ar"): AreaGroup[] {
  const byName = new Intl.Collator(locale, { numeric: true });
  return (["CAIRO", "GIZA", "OTHER"] as const)
    .map((key) => ({ key, zones: zones.filter((z) => (z.governorate ?? "OTHER") === key).sort((a, b) => byName.compare(a.name, b.name)) }))
    .filter((g) => g.zones.length > 0);
}
