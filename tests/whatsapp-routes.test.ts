import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signBody } from "@/lib/whatsapp/signature";

// These tests never reach the database: every case is rejected (or answered) before any query.
vi.mock("@/server/supabase-admin", () => ({ createAdminClient: () => { throw new Error("must not be reached"); } }));
const KEYS = ["WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "CRON_SECRET"];
const saved: Record<string, string | undefined> = {};
beforeEach(() => { for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; } });
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
const configure = () => { process.env.WHATSAPP_APP_SECRET = "appsecret"; process.env.WHATSAPP_VERIFY_TOKEN = "verify-me"; process.env.WHATSAPP_ACCESS_TOKEN = "tok"; process.env.WHATSAPP_PHONE_NUMBER_ID = "555"; process.env.CRON_SECRET = "cron-secret-value"; };
const hook = () => import("@/app/api/whatsapp/webhook/route");
const proc = () => import("@/app/api/whatsapp/process/route");
const req = (url: string, init?: RequestInit) => new NextRequest(`http://localhost${url}`, init as never);

describe("webhook verification (GET)", () => {
  it("echoes the challenge only for the right token", async () => {
    configure(); const { GET } = await hook();
    const ok = await GET(req("/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345"));
    expect(ok.status).toBe(200); expect(await ok.text()).toBe("12345");
    for (const q of ["hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1", "hub.mode=subscribe&hub.challenge=1", "hub.mode=unsubscribe&hub.verify_token=verify-me&hub.challenge=1", "hub.mode=subscribe&hub.verify_token=verify-me"]) expect((await GET(req(`/api/whatsapp/webhook?${q}`))).status).toBe(403);
  });
  it("refuses everything while no verify token is configured", async () => {
    const { GET } = await hook();
    expect((await GET(req("/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=1"))).status).toBe(403);
    expect((await GET(req("/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=undefined&hub.challenge=1"))).status).toBe(403);
  });
});

describe("webhook delivery (POST)", () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  it("is unavailable until configured", async () => {
    const { POST } = await hook();
    expect((await POST(req("/api/whatsapp/webhook", { method: "POST", body }))).status).toBe(503);
  });
  it("rejects missing, wrong and tampered signatures before reading anything", async () => {
    configure(); const { POST } = await hook();
    expect((await POST(req("/api/whatsapp/webhook", { method: "POST", body }))).status).toBe(401);
    expect((await POST(req("/api/whatsapp/webhook", { method: "POST", body, headers: { "x-hub-signature-256": await signBody(body, "wrong-secret") } }))).status).toBe(401);
    expect((await POST(req("/api/whatsapp/webhook", { method: "POST", body: body + " ", headers: { "x-hub-signature-256": await signBody(body, "appsecret") } }))).status).toBe(401);
    expect((await POST(req("/api/whatsapp/webhook", { method: "POST", body, headers: { "x-hub-signature-256": "sha256=abc" } }))).status).toBe(401);
  });
  it("rejects oversize bodies", async () => {
    configure(); const { POST } = await hook();
    const big = "x".repeat(1_000_001);
    expect((await POST(req("/api/whatsapp/webhook", { method: "POST", body: big, headers: { "x-hub-signature-256": await signBody(big, "appsecret") } }))).status).toBe(413);
  });
  it("answers 400 for a correctly signed body that is not JSON", async () => {
    configure(); const { POST } = await hook();
    const bad = "not json";
    expect((await POST(req("/api/whatsapp/webhook", { method: "POST", body: bad, headers: { "x-hub-signature-256": await signBody(bad, "appsecret") } }))).status).toBe(400);
  });
});

describe("queue worker endpoint", () => {
  it("is off until a CRON_SECRET exists, and needs the exact secret afterwards", async () => {
    const { POST, GET } = await proc();
    expect((await POST(req("/api/whatsapp/process", { method: "POST" }))).status).toBe(503);
    configure();
    for (const h of [undefined, "Bearer wrong", "cron-secret-value", "Bearer "]) {
      const headers = h ? { authorization: h } : undefined;
      expect((await POST(req("/api/whatsapp/process", { method: "POST", headers }))).status).toBe(401);
      expect((await GET(req("/api/whatsapp/process", { headers }))).status).toBe(401);
    }
    expect((await GET(req("/api/whatsapp/process?secret=cron-secret-value"))).status).toBe(401);     // secrets never travel in the URL
  });
  it("with the right secret but no WhatsApp credentials it reports 'not configured' and sends nothing", async () => {
    process.env.CRON_SECRET = "cron-secret-value"; const { POST } = await proc();
    const r = await POST(req("/api/whatsapp/process", { method: "POST", headers: { authorization: "Bearer cron-secret-value" } }));
    expect(r.status).toBe(200); expect(await r.json()).toMatchObject({ ok: true, configured: false });
  });
});
