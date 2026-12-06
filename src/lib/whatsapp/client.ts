/** Thin WhatsApp Cloud API client. Pure fetch (no SDK), the fetch function is injectable so tests never touch the network. */
export type WaConfig = { token: string; phoneNumberId: string; version: string; base?: string };
export type SendResult = { ok: true; id: string } | { ok: false; error: string; retryable: boolean; code: number | null };
type Fetch = typeof fetch;
const GRAPH = "https://graph.facebook.com";
const root = (cfg: WaConfig) => cfg.base ?? GRAPH;

export function readConfig(env: Record<string, string | undefined>): WaConfig | null {
  const token = env.WHATSAPP_ACCESS_TOKEN?.trim(); const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId || !/^\d+$/.test(phoneNumberId)) return null;
  const version = /^v\d+\.\d+$/.test(env.WHATSAPP_API_VERSION?.trim() ?? "") ? env.WHATSAPP_API_VERSION!.trim() : "v21.0";
  const b = env.WHATSAPP_API_BASE?.trim().replace(/\/+$/, "");       // only for tests against a fake Meta server
  return { token, phoneNumberId, version, ...(b && /^https?:\/\//.test(b) ? { base: b } : {}) };
}
async function post(cfg: WaConfig, body: unknown, f: Fetch): Promise<SendResult> {
  let res: Response;
  try {
    res = await f(`${root(cfg)}/${cfg.version}/${cfg.phoneNumberId}/messages`, { method: "POST", headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  } catch (e) { return { ok: false, error: `network: ${(e as Error).message}`.slice(0, 300), retryable: true, code: null }; }
  const json = (await res.json().catch(() => null)) as { messages?: { id?: string }[]; error?: { message?: string; code?: number; error_data?: { details?: string } } } | null;
  const id = json?.messages?.[0]?.id;
  if (res.ok && id) return { ok: true, id };
  const code = json?.error?.code ?? null;
  const msg = [code, json?.error?.message, json?.error?.error_data?.details].filter(Boolean).join(" ").slice(0, 300) || `HTTP ${res.status}`;
  // Server trouble and rate limits are worth retrying; a bad token, bad number, or rejected template will not fix itself.
  return { ok: false, error: msg, retryable: res.status >= 500 || res.status === 429 || code === 130429 || code === 131056, code };
}
export const sendText = (cfg: WaConfig, to: string, text: string, f: Fetch = fetch) =>
  post(cfg, { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: text.slice(0, 4096) } }, f);
export const sendTemplate = (cfg: WaConfig, to: string, name: string, lang: string, params: string[], f: Fetch = fetch) =>
  post(cfg, { messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: lang }, ...(params.length ? { components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] } : {}) } }, f);

/** Two steps: ask Graph for the media URL, then download the bytes with the same token. */
export async function downloadMedia(cfg: WaConfig, mediaId: string, maxBytes: number, f: Fetch = fetch): Promise<{ ok: true; bytes: Uint8Array<ArrayBuffer>; mime: string | null } | { ok: false; error: string }> {
  if (!/^\d{3,40}$/.test(mediaId)) return { ok: false, error: "bad media id" };
  try {
    const meta = await f(`${root(cfg)}/${cfg.version}/${mediaId}`, { headers: { authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(15000) });
    const m = (await meta.json().catch(() => null)) as { url?: string; mime_type?: string; file_size?: number } | null;
    if (!meta.ok || !m?.url) return { ok: false, error: `media lookup failed (${meta.status})` };
    if (typeof m.file_size === "number" && m.file_size > maxBytes) return { ok: false, error: "too_big" };
    let host = ""; try { host = new URL(m.url).hostname; } catch { return { ok: false, error: "bad media url" }; }
    const testHost = cfg.base ? new URL(cfg.base).hostname : null;
    if (host !== testHost && !/(^|\.)(fbcdn\.net|facebook\.com|whatsapp\.net|fbsbx\.com)$/.test(host)) return { ok: false, error: "unexpected media host" };   // never send our token to a stranger
    const file = await f(m.url, { headers: { authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(30000) });
    if (!file.ok) return { ok: false, error: `download failed (${file.status})` };
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length > maxBytes) return { ok: false, error: "too_big" };
    return { ok: true, bytes, mime: m.mime_type ?? null };
  } catch (e) { return { ok: false, error: `network: ${(e as Error).message}`.slice(0, 200) }; }
}
