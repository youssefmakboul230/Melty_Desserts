"use server";
import { loyaltySchema } from "@/lib/loyalty";
import { staffDb } from "@/server/admin-data";
import { errKey, field, finish, guard, num, readLocale, uuidSchema } from "@/server/admin-guard";

export async function saveLoyaltyRulesAction(f: FormData) {
  const loc = readLocale(f);
  const n = (k: string) => num(field(f, k)) ?? NaN;
  const p = loyaltySchema.safeParse({
    enabled: f.get("enabled") === "on", earn_points_per_egp: n("earn"), points_per_redemption_unit: n("unit"),
    egp_per_redemption_unit: n("value"), min_redeem_points: n("min"), max_redeem_percent_of_order: n("percent"),
  });
  if (!p.success) finish("loyalty", loc, "err", "invalid");
  await guard("loyalty.manage", loc, "loyalty", async (u) => {
    const { data, error } = await (await staffDb()).from("business_settings").update({ value: p.data, updated_by: u.id }).eq("key", "loyalty").select("key");
    const k = errKey(error); if (k) finish("loyalty", loc, "err", k);
    if (!data?.length) finish("loyalty", loc, "err", "forbidden");
  });
  finish("loyalty", loc, "ok", "saved");
}

export async function adjustPointsAction(f: FormData) {
  const loc = readLocale(f);
  const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish("customers", loc, "err", "invalid");
  const path = `customers/${id.data}`;
  const points = num(field(f, "points"));
  const reason = field(f, "reason").trim();
  if (points === null || !Number.isInteger(points) || points === 0) finish(path, loc, "err", "invalid");
  if (reason.length < 3 || reason.length > 200) finish(path, loc, "err", "reason");
  await guard("loyalty.manage", loc, path, async () => {
    const { error } = await (await staffDb()).rpc("loyalty_adjust", { p_customer: id.data, p_points: points, p_reason: reason });
    if (error?.message.includes("INSUFFICIENT_POINTS")) finish(path, loc, "err", "points");
    const k = errKey(error); if (k) finish(path, loc, "err", k);
  });
  finish(path, loc, "ok", "points");
}
