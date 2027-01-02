"use server";
import { endpointSchema, subscriptionSchema } from "@/lib/push/subscription";
import { requirePermission } from "@/server/auth";
import { removeDevice, saveDevice, sendTest } from "@/server/push/order-push";
import { createAdminClient } from "@/server/supabase-admin";

/** Turns notifications on for the device that calls it (or keeps its details fresh). `test` also sends one right away. */
export async function enablePushAction(input: unknown, test: boolean): Promise<{ ok: boolean; tested: boolean }> {
  try {
    const { user } = await requirePermission("orders.view");
    const sub = subscriptionSchema.parse(input);
    await saveDevice(createAdminClient(), user.id, sub);
    const error = test === true ? await sendTest(sub) : null;
    if (error) console.error("test push failed", error);
    return { ok: true, tested: !error };
  } catch (e) {
    console.error("push device not saved", (e as Error).message.slice(0, 200));
    return { ok: false, tested: false };
  }
}

export async function disablePushAction(endpoint: unknown): Promise<{ ok: boolean }> {
  try {
    await requirePermission("orders.view");
    await removeDevice(createAdminClient(), endpointSchema.parse(endpoint));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
