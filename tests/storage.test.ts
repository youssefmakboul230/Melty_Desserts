import { describe, expect, it } from "vitest";
import { parseFileKey, planDeletion, thresholdsFrom, usageLevel, type StoredFile } from "@/lib/storage";

import { deleteFiles } from "@/server/storage-maintenance";

const file = (o: Partial<StoredFile>): StoredFile => ({ bucket: "customer-uploads", path: "a.jpg", category: "customer_upload", size_bytes: 10, mime: "image/jpeg", created_at: "", used_by: null, order_id: null, order_number: null, keep_reason: null, excluded: false, settled_at: "", ...o });

describe("storage rules", () => {
  it("never allows unsettled evidence, and asks again for files in use", () => {
    const files = [file({ path: "free" }), file({ path: "used", used_by: "product" }), file({ path: "proof", used_by: "payment", keep_reason: "under_review" })];
    expect(planDeletion(files, false).allowed.map((f) => f.path)).toEqual(["free"]);
    expect(planDeletion(files, false).needsConfirm.map((f) => f.path)).toEqual(["used"]);
    expect(planDeletion(files, true).allowed.map((f) => f.path)).toEqual(["free", "used"]);
    expect(planDeletion(files, true).blocked.map((f) => f.path)).toEqual(["proof"]);
  });
  it("lets the owner override protected evidence only when asked", () => {
    const files = [file({ path: "proof", used_by: "payment", keep_reason: "under_review" }), file({ path: "used", used_by: "product" })];
    expect(planDeletion(files, false, true).allowed.map((f) => f.path)).toEqual(["proof"]);
    expect(planDeletion(files, false, true).needsConfirm.map((f) => f.path)).toEqual(["used"]);
    expect(planDeletion(files, true).allowed.map((f) => f.path)).toEqual(["used"]);
  });
  it("warns at the configured levels", () => {
    const t = thresholdsFrom({ warn_percent: 70, critical_percent: 85 });
    expect([usageLevel(69, 100, t), usageLevel(70, 100, t), usageLevel(85, 100, t)]).toEqual(["ok", "warn", "critical"]);
    expect(thresholdsFrom({ warn_percent: 90, critical_percent: 50 })).toEqual({ warn_percent: 70, critical_percent: 85 });
  });
  it("rejects unknown buckets and path tricks", () => {
    expect(parseFileKey("payment-proofs/o/1.jpg")).toEqual({ bucket: "payment-proofs", path: "o/1.jpg" });
    expect(parseFileKey("secrets/x")).toBeNull();
    expect(parseFileKey("payment-proofs/../x")).toBeNull();
    expect(parseFileKey("payment-proofs/")).toBeNull();
  });
});

describe("deleting through the Storage API", () => {
  it("records only the files the API really removed", async () => {
    const calls: { rpc?: Record<string, unknown>; update?: Record<string, unknown> } = {};
    const db = {
      from: () => ({
        insert: () => ({ select: () => ({ single: async () => ({ data: { id: "run" }, error: null }) }) }),
        update: (v: Record<string, unknown>) => { calls.update = v; return { eq: async () => ({ error: null }) }; },
      }),
      storage: { from: () => ({ remove: async () => ({ data: [{ name: "a.jpg" }], error: null }) }) },
      rpc: async (_n: string, args: Record<string, unknown>) => { calls.rpc = args; return { error: null }; },
    };
    const r = await deleteFiles(db as never, [file({}), file({ path: "b.jpg" })], "BULK", "x", "u1");
    expect(r).toEqual({ deleted: 1, bytes: 10, failed: 1 });
    expect((calls.rpc!.p_files as { path: string }[]).map((f) => f.path)).toEqual(["a.jpg"]);
    expect(calls.update).toMatchObject({ status: "FAILED", files_deleted: 1 });
  });
});
