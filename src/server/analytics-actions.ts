"use server";
import { segmentSchema } from "@/lib/analytics";
import { staffDb } from "@/server/admin-data";
import { errKey, field, finish, guard, num, readLocale } from "@/server/admin-guard";

const KEYS = ["new_days", "frequent_orders", "frequent_days", "high_spend", "vip_orders", "vip_spend", "at_risk_days", "inactive_days"] as const;

export async function saveSegmentRulesAction(f: FormData) {
  const loc = readLocale(f);
  const p = segmentSchema.safeParse(Object.fromEntries(KEYS.map((k) => [k, num(field(f, k)) ?? NaN])));
  if (!p.success) finish("analytics", loc, "err", "invalid");
  await guard("settings.manage", loc, "analytics", async (u) => {
    const { data, error } = await (await staffDb()).from("business_settings").update({ value: p.data, updated_by: u.id }).eq("key", "segments").select("key");
    const k = errKey(error); if (k) finish("analytics", loc, "err", k);
    if (!data?.length) finish("analytics", loc, "err", "forbidden");
  });
  finish("analytics", loc, "ok", "saved");
}
