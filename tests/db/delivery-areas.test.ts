import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session, type Fx } from "./helpers";

// The seed file wraps itself in a transaction; the test already runs inside one.
const seed = readFileSync("supabase/seed_delivery_areas.sql", "utf8").replace(/^(begin|commit);$/gm, "");
type Zone = { id: string; governorate: string | null; name_en: string; name_ar: string; fee: string; distance_km: string; is_active: boolean; est_minutes_min: number | null };
const feeFor = (km: number) => (km <= 5 ? 50 : km <= 10 ? 60 : km <= 20 ? 75 : km <= 30 ? 85 : km <= 40 ? 95 : 110);

let db: PGlite;
let s: Session;
let f: Fx;
let zones: Zone[];
const load = async () => (await s.q<Zone>("select * from public.delivery_zones")).rows;
const quote = async (zone: string) =>
  (await s.q<{ r: { issues: { code: string }[]; delivery_fee: number } }>("select public.compute_quote($1::jsonb, $2, null) r", [JSON.stringify([{ variant_id: f.variant, qty: 1 }]), zone])).rows[0].r;

beforeAll(async () => {
  db = await createDb();
  s = new Session(db);
  await s.begin();
  f = await fixtures(s);
  await s.su();
  await s.q("update public.inventory set quantity = 10 where variant_id = $1", [f.variant]);
  await s.q("update public.delivery_zones set est_minutes_min = 60, est_minutes_max = 120 where name_en = 'Cairo'");
  await db.exec(seed);
  zones = await load();
}, 120_000);
afterAll(async () => { await s.rollback(); });

describe("Cairo and Giza delivery areas", () => {
  it("prices every area by its distance band, upper limit included", () => {
    const areas = zones.filter((z) => z.governorate);
    expect(areas.length).toBeGreaterThan(150);
    for (const z of areas) expect(Number(z.fee), `${z.name_en} ${z.distance_km} km`).toBe(feeFor(Number(z.distance_km)));
    expect(new Set(areas.map((z) => z.governorate))).toEqual(new Set(["CAIRO", "GIZA"]));
    expect(new Set(areas.map((z) => z.name_ar)).size).toBe(areas.length);
  });
  it("charges the area's own fee in the order total (Helwan is 95)", async () => {
    const helwan = zones.find((z) => z.name_en === "Helwan")!;
    const q = await quote(helwan.id);
    expect(q.issues).toEqual([]);
    expect(Number(q.delivery_fee)).toBe(95);
  });
  it("turns the old whole-Cairo zone off and keeps its delivery time on the new areas", async () => {
    const old = zones.find((z) => z.name_en === "Cairo")!;
    expect(old.is_active).toBe(false);
    expect((await quote(old.id)).issues.map((i) => i.code)).toContain("ZONE_INVALID");
    expect(zones.find((z) => z.name_en === "Helwan")!.est_minutes_min).toBe(60);
  });
  it("adds nothing when run again and keeps a fee the shop changed by hand", async () => {
    await s.q("update public.delivery_zones set fee = 90 where name_en = 'Helwan'");
    await db.exec(seed);
    const again = await load();
    expect(again.length).toBe(zones.length);
    expect(Number(again.find((z) => z.name_en === "Helwan")!.fee)).toBe(90);
  });
});
