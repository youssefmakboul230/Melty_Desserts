import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/server/supabase-admin";
import { processQueue } from "./outbound";
import { waEnv } from "./shared";

/** Right after something happens (order placed, status changed) send what is queued, without making the customer or staff wait.
 *  If this does not run or fails, the scheduled run picks the messages up, so nothing is lost. */
export function kickNotifications(): void {
  try {
    after(async () => {
      const { config } = waEnv();
      if (!config) return;
      try { await processQueue(createAdminClient(), { cfg: config }, 10); } catch { /* the scheduled run will retry */ }
    });
  } catch { /* called outside a request: nothing to do */ }
}
