/** Runs scripts/backup.mjs against a small fake Supabase on this machine. No real data or keys are involved. */
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";

let server: Server;
let base = "";
const dir = mkdtempSync(path.join(tmpdir(), "melty-backup-"));

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    const json = (body: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      if (url.pathname === "/rest/v1/") return json({ definitions: { things: { properties: { id: {} } } } });
      if (url.pathname === "/rest/v1/things") return json([{ id: 1 }, { id: 2 }]);
      if (url.pathname === "/auth/v1/admin/users") return json({ users: [{ id: "u1", email: "a@example.test", created_at: "2026-01-01", secret_field: "no" }] });
      if (url.pathname.startsWith("/storage/v1/object/list/")) {
        const prefix = JSON.parse(body || "{}").prefix ?? "";
        if (!url.pathname.endsWith("payment-proofs")) return json([]);
        return json(prefix === "" ? [{ name: "order1", id: null }] : [{ name: "a.png", id: "f1" }]);
      }
      if (url.pathname === "/storage/v1/object/payment-proofs/order1/a.png") { res.writeHead(200, { "content-type": "image/png" }); return res.end("PNGDATA"); }
      res.writeHead(404); res.end("{}");
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

it("saves tables, account emails and files", async () => {
  await promisify(execFile)(process.execPath, ["scripts/backup.mjs"], { env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SECRET_KEY: "fake-key", BACKUP_DIR: dir } });
  const out = path.join(dir, readdirSync(dir)[0]);
  const read = (p: string) => readFileSync(path.join(out, p), "utf8");
  expect(JSON.parse(read("tables/things.json"))).toHaveLength(2);
  expect(read("accounts.json")).not.toContain("secret_field");
  expect(read("files/payment-proofs/order1/a.png")).toBe("PNGDATA");
  expect(JSON.parse(read("summary.json"))).toMatchObject({ tables: 1, rows: 2, files: 1, problems: [] });
}, 60_000);
