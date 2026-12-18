/** Date-range handling for the sales / profit / expenses pages. All days are Cairo calendar days (YYYY-MM-DD). */
export type RangeKey = "today" | "7d" | "30d" | "month" | "lastmonth" | "custom";
export const RANGE_KEYS: RangeKey[] = ["today", "7d", "30d", "month", "lastmonth", "custom"];
export type Range = { key: RangeKey; from: string; to: string };

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => fmt(new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY));

/** Today in Cairo as YYYY-MM-DD. `now` is injectable for tests. */
export function cairoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function parseRange(sp: { range?: string; from?: string; to?: string }, now: Date = new Date()): Range {
  const today = cairoToday(now);
  const key = (RANGE_KEYS as string[]).includes(sp.range ?? "") ? (sp.range as RangeKey) : "30d";
  const monthStart = `${today.slice(0, 8)}01`;
  switch (key) {
    case "today": return { key, from: today, to: today };
    case "7d": return { key, from: addDays(today, -6), to: today };
    case "month": return { key, from: monthStart, to: today };
    case "lastmonth": { const end = addDays(monthStart, -1); return { key, from: `${end.slice(0, 8)}01`, to: end }; }
    case "custom": {
      let from = sp.from && ISO.test(sp.from) ? sp.from : addDays(today, -29);
      let to = sp.to && ISO.test(sp.to) ? sp.to : today;
      if (to < from) [from, to] = [to, from];
      if (Date.parse(to) - Date.parse(from) > 365 * DAY) from = addDays(to, -365);   // the database allows at most 400 days
      return { key, from, to };
    }
    default: return { key: "30d", from: addDays(today, -29), to: today };
  }
}

/** Query string that keeps the chosen range when moving between report pages. */
export const rangeQuery = (r: Range): string => (r.key === "custom" ? `?range=custom&from=${r.from}&to=${r.to}` : `?range=${r.key}`);

/** Cairo UTC offset (minutes) at a moment in time (handles daylight saving). */
function cairoOffsetMinutes(ts: number): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ts));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(ts / 1000) * 1000) / 60000;
}
/** A `datetime-local` value ("2026-12-24T09:00") typed by staff means Cairo time; returns the real instant as ISO, or null if invalid/empty. */
export function cairoLocalToIso(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const guess = Date.parse(`${v}:00Z`);
  if (Number.isNaN(guess)) return null;
  return new Date(guess - cairoOffsetMinutes(guess) * 60000).toISOString();
}
/** The reverse: an ISO instant shown as a `datetime-local` value in Cairo time. */
export function isoToCairoLocal(iso: string | null): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? "" : new Date(ts + cairoOffsetMinutes(ts) * 60000).toISOString().slice(0, 16);
}

/** Start of a Cairo calendar day as a UTC instant. Cairo is UTC+2 or UTC+3 (daylight saving): the offset is the Cairo clock hour at UTC midnight. */
export function cairoInstant(day: string, addDays = 0): string {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`) + addDays * 86_400_000;
  const offset = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", hourCycle: "h23" }).format(new Date(utcMidnight))) % 24;
  return new Date(utcMidnight - offset * 3_600_000).toISOString();
}
