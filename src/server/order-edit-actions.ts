"use server";
import { editError, editOrderSchema, type EditError } from "@/lib/admin/order-edit";
import { staffDb } from "@/server/admin-data";
import { requirePermission } from "@/server/auth";

/** Changes what is in an order (quantities, added or removed products). The database prices, checks stock and logs who did it. */
export async function editOrderItemsAction(input: unknown): Promise<{ ok: true } | { ok: false; error: EditError }> {
  try {
    await requirePermission("orders.adjust_price");
  } catch {
    return { ok: false, error: "forbidden" };
  }
  const p = editOrderSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const { error } = await (await staffDb()).rpc("edit_order_items", {
    p_order: p.data.id, p_seen: p.data.seen,
    p_items: p.data.items.map((i) => ({ item_id: i.itemId, qty: i.qty })),
    p_add: p.data.add.map((i) => ({ variant_id: i.variantId, qty: i.qty, picks: i.picks ?? null })),
  });
  if (!error) return { ok: true };
  const kind = editError(error.message, error.details);
  if (kind === "failed") console.error("order edit failed", error.code, error.message.slice(0, 120));
  return { ok: false, error: kind };
}
